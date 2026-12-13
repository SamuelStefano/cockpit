import { TEAM_MSG_ID_RE } from '../../shared/team-messages';
import { isResendable } from '../../shared/ronda';
import { PANEL_BLOCKED_WINDOW_MS } from '../../shared/village-panel';
import { redactSecrets } from '../redact-secrets';
import { readTeamLog } from '../team-log';
import { releaseToOutbox, type ReleaseResult } from '../team-held';

export type ResendResult = ReleaseResult;

// Pause and the hourly budget still judge it in the outbox.
export async function resendHeldMessage(id: unknown, now = Date.now(), confirmed = false): Promise<ResendResult> {
  if (typeof id !== 'string' || !TEAM_MSG_ID_RE.test(id)) return { ok: false, reason: 'mensagem inválida' };
  const log = await readTeamLog();
  const held = log.find((m) => m.id === id);
  if (!held || held.status !== 'blocked') return { ok: false, reason: 'mensagem não está retida' };
  if (now - held.ts > PANEL_BLOCKED_WINDOW_MS) return { ok: false, reason: 'mensagem antiga demais' };
  if (!isResendable(held)) return { ok: false, reason: 'mensagem não pode ser reenviada' };
  if (!confirmed && redactSecrets(held.text) !== held.text) return { ok: false, reason: 'confirme a entrega do possível segredo' };
  return releaseToOutbox(held, log, now);
}
