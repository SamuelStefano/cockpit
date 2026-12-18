import { link, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { TeamBot } from '../shared/protocol';
import { resendIdOf } from '../shared/ronda';
import { botName, judgeTeamMessage, MAX_TEAM_HARD_HOPS, VILLAGE_SENDER, type HeldTeamMessage, type TeamMessage } from '../shared/team-messages';
import { redactSecrets } from './redact-secrets';
import { heldNoticeText } from './team-held-notice';
import { hasLogged, isTeamPaused, readTeamLog, sentSince, teamLogFile, teamOutboxDir } from './team-log';
import { withFileLockAsync } from './ws/file-lock';

export const MAX_HELD = 50;
export const HELD_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Counted from the first held message, never extended: the delay stays bounded.
export const NOTICE_WINDOW_MS = 3 * 60 * 1000;

// `last`: the latest failed attempt. It lives on the item because the log rotates.
// `notify`: the chief is still owed a notice. `batch`: that notice's id, saved
// before it is spooled so a replay after a crash carries the same members.
// `omitted` and `since`: owed messages the cap pushed out, and the oldest of them.
interface Held { id: string; from: string; to: string; text: string; ts: number; last?: { id: string; reason: string }; notify?: true; batch?: string; omitted?: number; since?: number }

const heldFile = () => join(dirname(teamLogFile()), 'team-held.json');

// Each retry needs a fresh id (the outbox drops a logged one), derived from the
// previous attempt so that every release path still lands on the same file.
const nextAttempt = (h: Held) => resendIdOf(h.last?.id ?? h.id);
const wentOut = (m: TeamMessage) => m.status === 'delivered' || m.status === 'queued';

// Folds the logged outcome of the pending attempts into the item: null once one went out.
function settle(h: Held, log: TeamMessage[]): Held | null {
  for (let item = h; ;) {
    const id = nextAttempt(item);
    const entry = log.find((m) => m.id === id);
    if (!entry) return item;
    if (wentOut(entry)) return null;
    item = { ...item, last: { id, reason: entry.reason ?? 'não consegui entregar' } };
  }
}

// Attempts written to the outbox and not yet logged, claimed ones included.
async function spooledIds(): Promise<Set<string>> {
  const dirs = [teamOutboxDir(), join(teamOutboxDir(), 'processing')];
  const names = (await Promise.all(dirs.map((d) => readdir(d).catch(() => [] as string[])))).flat();
  return new Set(names.filter((n) => n.endsWith('.json')).map((n) => n.split('.')[0]));
}

async function read(now: number): Promise<Held[]> {
  let raw: unknown;
  try { raw = JSON.parse(await readFile(heldFile(), 'utf8')); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  return (raw as Held[]).filter((h) => h && typeof h.id === 'string' && typeof h.text === 'string' && now - h.ts <= HELD_TTL_MS);
}

// Passes what a leaving item owes to another one of the same sender, so the notice can still count it.
function handOver(items: Held[], gone: Held, count: number): boolean {
  const heir = items.find((h) => h.from === gone.from && h.notify);
  if (!heir || !count) return false;
  heir.omitted = (heir.omitted ?? 0) + count;
  heir.since = Math.min(heir.since ?? heir.ts, gone.since ?? gone.ts);
  return true;
}

function capHeld(items: Held[]): Held[] {
  const kept = items.slice(-MAX_HELD);
  for (const gone of items.slice(0, -MAX_HELD)) {
    if (gone.notify && !handOver(kept, gone, 1 + (gone.omitted ?? 0))) console.warn(`[team-held] ${gone.id} saiu pelo limite sem aviso`);
  }
  return kept;
}

// Writes what `log` settled, so it survives the log rotating. Call under the lock.
async function load(now: number, log: TeamMessage[]): Promise<Held[]> {
  const before = await read(now);
  const after = before.map((h) => settle(h, log));
  const items = after.filter((h): h is Held => !!h);
  if (after.some((h, i) => h !== before[i])) await save(items);
  return items;
}

async function save(items: Held[]): Promise<void> {
  const file = heldFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(items), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}

// The outbox reports each outcome before logging it, so a delivered text leaves
// this file even when nobody is watching the strip.
export async function settleHeld(entry: TeamMessage, now = Date.now()): Promise<void> {
  if (!(await read(now)).some((h) => nextAttempt(h) === entry.id)) return;
  await withFileLockAsync(heldFile(), () => load(now, [entry]));
}

export async function holdMessage(m: Held, log: TeamMessage[], now = Date.now(), notify = false): Promise<void> {
  await withFileLockAsync(heldFile(), async () => {
    const items = await load(now, log);
    if (items.some((h) => h.from === m.from && h.to === m.to && h.text === m.text)) return;
    await save(capHeld([...items, { id: m.id, from: m.from, to: m.to, text: m.text, ts: now, ...(notify ? { notify: true as const } : {}) }]));
  });
}

const noticeId = (heldId: string) => `m${createHash('sha256').update(`held-notice:${heldId}`).digest('hex').slice(0, 24)}`;

const windowStart = (h: Held) => h.since ?? h.ts;

// Assigns a batch to every sender whose window has closed. Items come in hold order.
function closeWindows(items: Held[], now: number): Held[] {
  const open = new Map<string, Held>();
  return items.map((h) => {
    if (!h.notify || h.batch) return h;
    let first = open.get(h.from);
    if (!first || h.ts > windowStart(first) + NOTICE_WINDOW_MS) open.set(h.from, first = h);
    return now >= windowStart(first) + NOTICE_WINDOW_MS ? { ...h, batch: noticeId(first.id) } : h;
  });
}

const owed = (items: Held[], now: number) => items.some((h) => h.notify && (h.batch || now >= windowStart(h) + NOTICE_WINDOW_MS));

export async function listHeld(team: TeamBot[], now = Date.now()): Promise<HeldTeamMessage[]> {
  // Spool before log: an attempt handled in between reads as logged, not as idle.
  const spooled = await spooledIds();
  const log = await readTeamLog();
  const items = await withFileLockAsync(heldFile(), () => load(now, log));
  return items.map((h) => {
    const text = redactSecrets(h.text);
    const sending = spooled.has(nextAttempt(h));
    return {
      id: h.id, from: botName(team, h.from), to: botName(team, h.to), text, ts: h.ts,
      ...(text !== h.text ? { masked: true } : {}),
      ...(sending ? { sending } : h.last ? { failure: redactSecrets(h.last.reason) } : {}),
    };
  });
}

export type ReleaseResult = { ok: true; id: string } | { ok: false; reason: string };

// False when a file for this id is already waiting.
async function spoolOnce(m: { id: string; from: string; to: string; text: string; hop: number; ts: number; notice?: true }): Promise<boolean> {
  const dir = teamOutboxDir();
  const target = join(dir, `${m.id}.json`);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `${m.id}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  await writeFile(tmp, JSON.stringify(m), { encoding: 'utf8', flag: 'wx' });
  try { await link(tmp, target); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false; throw e; }
  finally { await unlink(tmp).catch(() => {}); }
  return true;
}

// Tells the sender's chief that messages are stuck. It travels at the hop limit, so
// whatever the chief's turn sends is refused: the notice can never extend a chain.
async function spoolNotice(id: string, held: Held[], team: TeamBot[], now: number): Promise<void> {
  const sender = team.find((b) => b.id === held[0].from);
  const chief = team.find((b) => b.id === sender?.parentId);
  if (!sender || !chief || chief.id === sender.id) return;
  const text = heldNoticeText(sender, held, team);
  await spoolOnce({ id, from: VILLAGE_SENDER, to: chief.id, text, hop: MAX_TEAM_HARD_HOPS, ts: now, notice: true });
}

// Run by the outbox drain, so a deploy hold postpones it and a restart resumes it.
export async function flushHeldNotices(getTeam: () => Promise<TeamBot[]>, now = Date.now()): Promise<void> {
  if (!owed(await read(now), now)) return;
  await withFileLockAsync(heldFile(), async () => {
    const team = await getTeam();
    // An unreadable roster must not pass for "no chief" and drop the notice.
    if (!team.length) return;
    // A release on its way needs no notice: the owner is already handling it.
    const spooled = await spooledIds();
    const loaded = await load(now, await readTeamLog());
    const released = loaded.filter((h) => h.notify && spooled.has(nextAttempt(h)));
    const waiting = loaded.map((h) => {
      if (!released.includes(h)) return h;
      const { notify: _n, batch: _b, omitted: _o, since: _s, ...rest } = h;
      return rest;
    });
    for (const h of released) handOver(waiting, h, h.omitted ?? 0);
    let items = closeWindows(waiting, now);
    await save(items);
    for (const id of new Set(items.flatMap((h) => h.batch ?? []))) {
      await spoolNotice(id, items.filter((h) => h.batch === id), team, now);
      items = items.map((h) => {
        if (h.batch !== id) return h;
        const { notify: _n, batch: _b, omitted: _o, since: _s, ...rest } = h;
        return rest;
      });
      await save(items);
    }
  });
}

// A human release starts a fresh chain (hop 1). The id derives from the original,
// and link() fails on an existing file, so every release path delivers it once.
export async function releaseToOutbox(m: { id: string; from: string; to: string; text: string }, log: TeamMessage[], now = Date.now()): Promise<ReleaseResult> {
  const next = resendIdOf(m.id);
  if (hasLogged(log, next)) return { ok: false, reason: 'já reenviada' };
  if (!await spoolOnce({ id: next, from: m.from, to: m.to, text: m.text, hop: 1, ts: now })) return { ok: false, reason: 'já reenviada' };
  return { ok: true, id: next };
}

// `confirmed`: the owner accepted that a masked text is delivered as written.
export async function deliverHeld(id: unknown, team: TeamBot[], now = Date.now(), confirmed = false): Promise<ReleaseResult> {
  return withFileLockAsync(heldFile(), async (): Promise<ReleaseResult> => {
    const spooled = await spooledIds();
    const log = await readTeamLog();
    const held = (await load(now, log)).find((h) => h.id === id);
    if (!held) return { ok: false, reason: 'mensagem não está mais retida' };
    if (spooled.has(nextAttempt(held))) return { ok: false, reason: 'entrega em andamento' };
    if (!confirmed && redactSecrets(held.text) !== held.text) return { ok: false, reason: 'confirme a entrega do possível segredo' };
    // Refused here, it stays held; the outbox would drop it.
    const verdict = judgeTeamMessage({ paused: isTeamPaused(), hop: 1, sentLastHour: sentSince(log, held.from, now - 3_600_000) });
    if (!verdict.ok) return { ok: false, reason: verdict.reason };
    if (!team.some((b) => b.id === held.to)) return { ok: false, reason: 'destinatário não é da equipe' };
    return releaseToOutbox({ ...held, id: held.last?.id ?? held.id }, log, now);
  });
}

export async function discardHeld(id: unknown, now = Date.now()): Promise<void> {
  await withFileLockAsync(heldFile(), async () => {
    const items = await load(now, await readTeamLog());
    const gone = items.find((h) => h.id === id);
    const rest = items.filter((h) => h.id !== id);
    if (gone) handOver(rest, gone, gone.omitted ?? 0);
    await save(rest);
  });
}
