import type { ClientMsg } from '../../shared/protocol';
import type { Role } from '../auth';
import { isRootOnly } from '../../shared/root-frames';

// Checkpoint único de autorização por papel (DR-011 Fase 2 / DR-014). ALLOWLIST,
// não blocklist: só o que está listado é permitido — default-deny. Um blocklist
// (o antigo isAdminOnly) falhava-ABERTO: qualquer `t` novo no protocolo nascia
// liberado pro student por esquecimento. Aqui capability nova só existe quando
// concedida de propósito. Hoje é inerte (token único → role 'admin', que recebe
// tudo); arma o corte real quando o role passar a sair do token por-usuário.
//
// student = limita a superfície do DECK, não o LLM: sem admin-* (escreve ~/.claude.json,
// env.json, instala CLI, reinicia), sem bypass, sem mutação de metadados de sessão
// alheia (hide/unhide/purge/set-meta) nem listagem do arquivo (list-archived).
// `send` continua rodando tools (Bash/Write inclusive) NA BOX DO AGENTE — a
// contenção real é um processo/HOME por conta (server/auth.ts), não esta lista.
const STUDENT_ALLOWED: ReadonlySet<ClientMsg['t']> = new Set([
  'send', 'stop', 'ping', 'list', 'sync', 'open', 'open-full', 'search',
  'ctx-list', 'ctx-open', 'skill-list', 'skill-open', 'usage-list', 'upload-chunk', 'att-open',
  'refresh-models', 'plan-usage-get', 'grok-usage-get',
  // Read-only report about the box, and one cheap prompt through the same path as 'send'.
  'box-health-get', 'box-smoke-test',
  // Logs in the box's own CLI with a code only the human holds: no privilege gained.
  'claude-login-start', 'claude-login-code', 'claude-login-cancel',
  // Read-only `claude mcp list`.
  'mcps-get',
  // Read-only identity, not the admin-gated canvas-get graph build — needed
  // for the normal chat view's "this is the Orchestrator" banner.
  'orchestrator-get',
  'queue-add', 'queue-remove', 'queue-edit', 'queue-move', 'queue-clear', 'queue-get', 'queue-set-paused',
  // Só antecipa um item que o próprio student enfileirou: o dispatch passa o role
  // adiante e takeParked recusa item de admin (herdaria bypass).
  'queue-run-bg',
  // Só reordena e interrompe: o item continua rodando com o role de quem o
  // enfileirou, e 'stop' o student já tem. Não concede privilégio novo.
  'queue-run-now',
  // Equipe (fatia E): the dispatch coerces every bot a non-admin saves to the
  // restricted profile and limits the cron frames to bot routines
  // (ws/student-team.ts) — the frame alone grants no Bash.
  'team-get', 'team-save', 'team-delete',
  // Text-only one-shot with no tools (ws/agent-build.ts); one in flight per socket.
  'agent-build',
  // Text in, mp3 out, no tools and no state; same level as sending a chat message.
  'tts',
  // Mints a single-use transcription token; the account key stays on the box.
  'stt-token',
  'crons-get', 'cron-save', 'cron-delete', 'cron-run',
  // Read-only, limited to a bot in this account's team.json and to that bot's
  // workspace after realpath (ws/team-files-frames.ts, team-files.ts).
  'team-files-get', 'team-file-get',
  // Write: same scoping (ownBotId), plus writeBotFile limits a non-admin's
  // .claude/settings.json to deny/ask rules (an allow rule would widen the restricted profile).
  'team-file-put',
  // Read-only git history of a bot of this team (agents-repo-frames.ts); restore,
  // sync and the GitHub connect frames stay admin/root.
  'team-ws-log-get', 'team-ws-diff-get',
  // Counts/cwd/state of that bot. Pane preview is emptied for student in
  // sendBotComputer.
  'team-computer-get',
  // Monitor wall: agent id, name and enums only (shared/team-wall.ts), no transcript.
  'team-wall-get',
  // Company panel: ids, numbers and enums only (shared/village-panel.ts).
  'village-panel-get',
  // Read-only views through this box's `gh` login. `prs-merge` stays admin: it is an
  // irreversible write on GitHub with that login.
  'prs-get', 'prs-detail-get', 'prs-diff-get', 'prs-session-get',
]);

// `root` = this connection is the box owner's (listen mode, or the owner's dial
// agent behind a relay that already dropped these frames for non-root accounts).
// Default false: a caller that forgets it denies the owner frames.
// A raw shell on this box, outside the CLI permission model.
export const TERMINAL_FRAMES: ReadonlySet<ClientMsg['t']> = new Set<ClientMsg['t']>(['term-open', 'term-list', 'term-resume', 'term-input', 'term-resize', 'term-detach', 'term-close']);

// `ownTerminal` = whoever installed this box declared it the account's own machine
// (DECK_AGENT_TERMINAL=1). Never on a shared host: there the shell would read what
// the restricted profile hides (the CLI login, other files of that OS user).
export function authorize(role: Role, t: ClientMsg['t'], root = false, ownTerminal = false): boolean {
  if (isRootOnly(t) && !root) return false;
  if (role === 'admin') return true;
  if (TERMINAL_FRAMES.has(t)) return ownTerminal;
  return STUDENT_ALLOWED.has(t);
}
