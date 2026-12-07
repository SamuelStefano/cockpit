import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TEAM_MSG_ID_RE } from '../../shared/team-messages';
import { isResendable, resendIdOf } from '../../shared/ronda';
import { PANEL_BLOCKED_WINDOW_MS } from '../../shared/village-panel';
import { hasLogged, readTeamLog, teamOutboxDir } from '../team-log';

export type ResendResult = { ok: true; id: string } | { ok: false; reason: string };

const exists = (p: string) => stat(p).then(() => true, () => false);

// A human release starts a fresh chain (hop 1); pause and the hourly budget still judge it in the outbox.
export async function resendHeldMessage(id: unknown, now = Date.now()): Promise<ResendResult> {
  if (typeof id !== 'string' || !TEAM_MSG_ID_RE.test(id)) return { ok: false, reason: 'mensagem inválida' };
  const log = await readTeamLog();
  const held = log.find((m) => m.id === id);
  if (!held || held.status !== 'blocked') return { ok: false, reason: 'mensagem não está retida' };
  if (now - held.ts > PANEL_BLOCKED_WINDOW_MS) return { ok: false, reason: 'mensagem antiga demais' };
  if (!isResendable(held)) return { ok: false, reason: 'mensagem não pode ser reenviada' };
  const next = resendIdOf(id);
  const dir = teamOutboxDir();
  const target = join(dir, `${next}.json`);
  if (hasLogged(log, next) || await exists(target)) return { ok: false, reason: 'já reenviada' };
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `${next}.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify({ id: next, from: held.from, to: held.to, text: held.text, hop: 1, ts: now }), 'utf8');
  await rename(tmp, target);
  return { ok: true, id: next };
}
