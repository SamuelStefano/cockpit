import type { WebSocket } from 'ws';
import type { BotComputer, TeamBot } from '../../shared/protocol';
import type { Role } from '../auth';
import { getTeam } from '../team';
import { listBotFiles, readBotFile, writeBotFile } from '../team-files';
import { botComputer } from '../team-computer';
import { recordSave } from '../agents-repo/history';
import { redactSecrets } from '../redact-secrets';
import { send } from './broadcast';

// Only a bot of this account's team: a leftover workspace of a deleted bot, or
// any other dir under bots/, is never served.
export function ownBotId(team: Pick<TeamBot, 'id'>[], botId: unknown): string | undefined {
  return typeof botId === 'string' && team.some((b) => b.id === botId) ? botId : undefined;
}

export async function sendBotFiles(ws: WebSocket, botId: unknown): Promise<void> {
  const id = ownBotId(await getTeam(), botId);
  const echo = typeof botId === 'string' ? botId : '';
  const r = id ? await listBotFiles(id) : { error: 'bot não encontrado' };
  if ('error' in r) send(ws, { t: 'team-files', botId: echo, items: [], error: r.error });
  else send(ws, { t: 'team-files', botId: echo, items: r });
}

export async function sendBotFile(ws: WebSocket, botId: unknown, path: unknown): Promise<void> {
  const id = ownBotId(await getTeam(), botId);
  const echo = typeof botId === 'string' ? botId : '';
  const p = typeof path === 'string' ? path : '';
  const r = id ? await readBotFile(id, path) : { error: 'bot não encontrado' };
  if ('error' in r) send(ws, { t: 'team-file', botId: echo, path: p, error: r.error });
  else send(ws, { t: 'team-file', botId: echo, path: p, mime: r.mime, size: r.size, mtime: r.mtime, dataB64: r.dataB64 });
}

// Any role, but only on a bot of this account's team (ownBotId, one team.json per
// account); the workspace and settings guards live in writeBotFile.
export async function saveBotFile(ws: WebSocket, botId: unknown, path: unknown, text: unknown, baseMtime: unknown, role: Role = 'student'): Promise<void> {
  const team = await getTeam();
  const id = ownBotId(team, botId);
  const echo = typeof botId === 'string' ? botId : '';
  const p = typeof path === 'string' ? path : '';
  const r = id ? await writeBotFile(id, path, text, baseMtime, { admin: role === 'admin' }) : { error: 'bot não encontrado' };
  if ('error' in r) { send(ws, { t: 'team-file-saved', botId: echo, path: p, ok: false, error: r.error }); return; }
  send(ws, { t: 'team-file-saved', botId: echo, path: p, ok: true, mtime: r.mtime });
  // History is best-effort: a git failure never turns a saved file into an error.
  await recordSave(id!, team.find((b) => b.id === id)?.name ?? id!, r.path).catch(() => false);
}

export async function sendBotComputer(ws: WebSocket, botId: unknown, role: Role = 'student'): Promise<void> {
  const id = ownBotId(await getTeam(), botId);
  const echo = typeof botId === 'string' ? botId : '';
  const r = id ? await botComputer(id) : { error: 'bot não encontrado' };
  if ('error' in r) send(ws, { t: 'team-computer', botId: echo, error: r.error });
  else send(ws, { t: 'team-computer', botId: echo, computer: role === 'admin' ? r : studentView(r) });
}

export const STUDENT_BOT_CWD = 'workspace';

// Student sees what the bot is doing (step, tool), never its pane, diff, command text
// or where the workspace lives on the box (COCKPIT_BOTS_DIR can sit outside HOME).
function studentView(c: BotComputer): BotComputer {
  const live = c.live ? { at: c.live.at, status: c.live.status, step: studentStep(c.live.step, c.cwd), stepIndex: c.live.stepIndex, stepTotal: c.live.stepTotal, tool: c.live.tool } : undefined;
  return { ...c, cwd: STUDENT_BOT_CWD, preview: [], ...(live ? { live } : {}) };
}

// The step is the bot's own free text: scrub it again here instead of trusting every
// writer of the live record, and hide the workspace and home paths like `cwd`.
export function studentStep(step: string | undefined, cwd: string, home = process.env.HOME ?? ''): string | undefined {
  if (!step) return step;
  const abs = home && cwd.startsWith('~/') ? `${home}${cwd.slice(1)}` : cwd;
  let out = redactSecrets(step);
  for (const p of [abs, cwd]) if (p) out = out.split(p).join(STUDENT_BOT_CWD);
  return home ? out.split(home).join('~') : out;
}
