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

interface Held { id: string; from: string; to: string; text: string; ts: number }

const heldFile = () => join(dirname(teamLogFile()), 'team-held.json');

// Each retry needs a fresh id (the outbox drops a logged one), derived from the
// previous attempt so that every release path still lands on the same file.
function attemptsOf(heldId: string, log: TeamMessage[]) {
  let from = heldId;
  let last: TeamMessage | undefined;
  for (;;) {
    const next = resendIdOf(from);
    const entry = log.find((m) => m.id === next);
    if (!entry) return { from, next, last };
    from = next;
    last = entry;
  }
}

const wentOut = (m?: TeamMessage) => m?.status === 'delivered' || m?.status === 'queued';

// Attempts written to the outbox and not yet logged, claimed ones included.
async function spooledIds(): Promise<Set<string>> {
  const dirs = [teamOutboxDir(), join(teamOutboxDir(), 'processing')];
  const names = (await Promise.all(dirs.map((d) => readdir(d).catch(() => [] as string[])))).flat();
  return new Set(names.filter((n) => n.endsWith('.json')).map((n) => n.split('.')[0]));
}

async function load(now: number, log: TeamMessage[]): Promise<Held[]> {
  let raw: unknown;
  try { raw = JSON.parse(await readFile(heldFile(), 'utf8')); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  return (raw as Held[]).filter((h) => h && typeof h.id === 'string' && typeof h.text === 'string'
    && now - h.ts <= HELD_TTL_MS && !wentOut(attemptsOf(h.id, log).last));
}

async function save(items: Held[]): Promise<void> {
  const file = heldFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(items), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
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
  return (await load(now, log)).map((h) => {
    const { next, last } = attemptsOf(h.id, log);
    const text = redactSecrets(h.text);
    const sending = spooled.has(next);
    return {
      id: h.id, from: botName(team, h.from), to: botName(team, h.to), text, ts: h.ts,
      ...(text !== h.text ? { masked: true } : {}),
      ...(sending ? { sending } : last ? { failure: redactSecrets(last.reason ?? 'não consegui entregar') } : {}),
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
    const { from, next } = attemptsOf(held.id, log);
    if (spooled.has(next)) return { ok: false, reason: 'entrega em andamento' };
    if (!confirmed && redactSecrets(held.text) !== held.text) return { ok: false, reason: 'confirme a entrega do possível segredo' };
    // Refused here, it stays held; the outbox would drop it.
    const verdict = judgeTeamMessage({ paused: isTeamPaused(), hop: 1, sentLastHour: sentSince(log, held.from, now - 3_600_000) });
    if (!verdict.ok) return { ok: false, reason: verdict.reason };
    if (!team.some((b) => b.id === held.to)) return { ok: false, reason: 'destinatário não é da equipe' };
    return releaseToOutbox({ ...held, id: from }, log, now);
  });
}

export async function discardHeld(id: unknown, now = Date.now()): Promise<void> {
  await withFileLockAsync(heldFile(), async () => {
    const items = await load(now, await readTeamLog());
    await save(items.filter((h) => h.id !== id));
  });
}
