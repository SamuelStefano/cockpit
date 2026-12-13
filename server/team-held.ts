import { link, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { TeamBot } from '../shared/protocol';
import { resendIdOf } from '../shared/ronda';
import { botName, judgeTeamMessage, type HeldTeamMessage, type TeamMessage } from '../shared/team-messages';
import { redactSecrets } from './redact-secrets';
import { hasLogged, isTeamPaused, readTeamLog, sentSince, teamLogFile, teamOutboxDir } from './team-log';
import { withFileLockAsync } from './ws/file-lock';

export const MAX_HELD = 50;
export const HELD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// `last`: the latest failed attempt. It lives on the item because the log rotates.
interface Held { id: string; from: string; to: string; text: string; ts: number; last?: { id: string; reason: string } }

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

export async function holdMessage(m: Held, log: TeamMessage[], now = Date.now()): Promise<void> {
  await withFileLockAsync(heldFile(), async () => {
    const items = await load(now, log);
    if (items.some((h) => h.from === m.from && h.to === m.to && h.text === m.text)) return;
    await save([...items, { id: m.id, from: m.from, to: m.to, text: m.text, ts: now }].slice(-MAX_HELD));
  });
}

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

// A human release starts a fresh chain (hop 1). The id derives from the original,
// and link() fails on an existing file, so every release path delivers it once.
export async function releaseToOutbox(m: { id: string; from: string; to: string; text: string }, log: TeamMessage[], now = Date.now()): Promise<ReleaseResult> {
  const next = resendIdOf(m.id);
  if (hasLogged(log, next)) return { ok: false, reason: 'já reenviada' };
  const dir = teamOutboxDir();
  const target = join(dir, `${next}.json`);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `${next}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  await writeFile(tmp, JSON.stringify({ id: next, from: m.from, to: m.to, text: m.text, hop: 1, ts: now }), { encoding: 'utf8', flag: 'wx' });
  try { await link(tmp, target); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') return { ok: false, reason: 'já reenviada' }; throw e; }
  finally { await unlink(tmp).catch(() => {}); }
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
    await save(items.filter((h) => h.id !== id));
  });
}
