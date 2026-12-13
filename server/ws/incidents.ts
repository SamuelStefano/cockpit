import { appendFileSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';

// Trilha em disco das falhas de TURNO. Os erros do app viviam só no websocket:
// apareciam (ou não) na tela e sumiam — não havia o que monitorar depois. Este
// arquivo é o log que o triador de incidentes (scripts/incident-ai.sh) lê pra
// acordar quando algo quebra e investigar com o histórico na mão.
export const INCIDENTS_PATH = process.env.COCKPIT_INCIDENTS ?? join(homedir(), '.cockpit', 'incidents.jsonl');

// Teto do arquivo: é lido por um one-shot de IA, e log sem teto vira prompt caro
// (e engole o disco da box, que é pequena).
const CAP_BYTES = 256 * 1024;
const KEEP_LINES = 200;
// Teto por LINHA. O teto do arquivo é conferido ANTES do append, então um único
// detail gordo (dump de stderr) passa por cima dele e vira prompt caro pro triador.
// Os chamadores hoje truncam por conta própria; o teto mora aqui pra que um chamador
// novo não precise lembrar.
const MAX_DETAIL = 400;

export type IncidentKind = 'silent-death' | 'cli-too-old' | 'orphan-resume' | 'run-error' | 'resume-exhausted' | 'reaped' | 'parked-requeue-cap' | 'file-lock-timeout' | 'parked-resume-morto' | 'parked-migrate-reject'
  // team.json exists but cannot be read: the queue loses every bot's session.
  | 'team-unreadable'
  // Gate de contexto (ws/ctx-guard.ts): sessão grande demais pra continuar, e
  // retomada automática cancelada pelo mesmo motivo. Viram incidente porque
  // exigem ação humana (handoff) — sem isso somem numa bolha de chat.
  | 'ctx-hard' | 'resume-ctx-cap'
  // Dead OAuth login (ws/auth-health.ts): needs a human /login, not a code fix.
  | 'auth-expired'
  // Memory gate (ws/mem-guard.ts, D1): a silent-death whose exit code/signal AND
  // the box's memory state at close time look like earlyoom/kernel-OOM, not a
  // generic crash — surfaced with a distinct user-facing message.
  | 'oom-kill'
  // External SIGTERM/SIGKILL on a box with memory to spare (ws/kill-class.ts): a
  // deploy, an earlyoom sweep or a manual pkill — NOT a crash. The turn is held
  // until the kill wave stops; 'give-up' means it never stopped in time.
  | 'external-kill' | 'external-kill-give-up';

export interface Incident {
  ts: string;
  kind: IncidentKind;
  sessionKey: string;
  sessionId?: string;
  // Só fato estrutural (duração, contagem, stderr do processo). NUNCA prompt do
  // usuário nem texto do modelo: este arquivo é colado no prompt de um triador de IA
  // com permissão de escrita, então conteúdo de conversa aqui seria um vetor de
  // injeção — e o log fica em disco em claro.
  detail?: string;
}

// Best-effort em tudo: registrar incidente NUNCA pode derrubar o turno que já está
// falhando (era o cenário de erro em cima de erro).
export function recordIncident(i: Omit<Incident, 'ts'>): void {
  try {
    mkdirSync(dirname(INCIDENTS_PATH), { recursive: true });
    rotateIfBig();
    const detail = i.detail ? i.detail.slice(0, MAX_DETAIL) : undefined;
    appendFileSync(INCIDENTS_PATH, `${JSON.stringify({ ts: new Date().toISOString(), ...i, detail })}\n`, 'utf8');
  } catch { /* log é diagnóstico, não crítico */ }
}

function rotateIfBig(): void {
  try {
    if (statSync(INCIDENTS_PATH).size <= CAP_BYTES) return;
    const kept = readFileSync(INCIDENTS_PATH, 'utf8').split('\n').filter(Boolean).slice(-KEEP_LINES);
    writeFileSync(INCIDENTS_PATH, `${kept.join('\n')}\n`, 'utf8');
  } catch { /* não existe ainda, ou corrompido: o append recria */ }
}
