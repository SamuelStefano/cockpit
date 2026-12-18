import { appendFile, lstat, mkdir, readFile, rename, utimes, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { TeamBot } from '../shared/protocol';
import { DEFERRED_CLOSE, DEFERRED_OPEN, deferredBlocks } from '../shared/bot-handoff';
import { isTeamBotId } from '../shared/team';
import { botName, TEAM_MSG_ID_RE } from '../shared/team-messages';
import { redactSecrets } from './redact-secrets';
import { handoffDir, handoffPath } from './team-rotate';
import { withFileLockAsync } from './ws/file-lock';

export const MAX_DEFERRED_BLOCKS = 10;
export const MAX_DEFERRED_TEXT_CHARS = 1_500;
export const MAX_HANDOFF_FILE_BYTES = 256 * 1024;

const LINE_BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;
const oneLine = (s: string) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 80);

export interface DeferredEntry { id: string; from: string; to: string; text: string; ts: number; hop: number }

export type DeferredWrite = { ok: true; path: string } | { ok: false; reason: string };

function cut(text: string): string {
  const chars = [...text];
  return chars.length > MAX_DEFERRED_TEXT_CHARS ? `${chars.slice(0, MAX_DEFERRED_TEXT_CHARS).join('')} … (cortado)` : text;
}

export function deferredBlock(m: DeferredEntry, team: Pick<TeamBot, 'id' | 'name'>[]): string {
  const body = cut(redactSecrets(m.text).trim()).split(LINE_BREAK).map((line) => `> ${line}`).join('\n');
  return [
    `${DEFERRED_OPEN}${m.id} -->`,
    `### Recado adiado de ${oneLine(botName(team, m.from))}`,
    `- de: ${oneLine(botName(team, m.from))} (${oneLine(m.from)})`,
    `- enviado: ${new Date(m.ts).toISOString()}`,
    `- saltos: ${m.hop}`,
    '- entregue no seu próximo turno livre; registro, não um pedido novo',
    '',
    body,
    DEFERRED_CLOSE,
    '',
  ].join('\n');
}

export function deferredTarget(to: unknown, team: Pick<TeamBot, 'id'>[]): string | null {
  if (!isTeamBotId(to) || !team.some((b) => b.id === to)) return null;
  const dir = resolve(handoffDir());
  const path = resolve(handoffPath(to));
  return dirname(path) === dir ? path : null;
}

async function current(path: string): Promise<{ text: string; atime: Date; mtime: Date } | null | 'refused'> {
  const st = await lstat(path).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
  if (!st) return null;
  if (!st.isFile()) return 'refused';
  if (st.size > MAX_HANDOFF_FILE_BYTES) return 'refused';
  return { text: await readFile(path, 'utf8'), atime: st.atime, mtime: st.mtime };
}

export async function logDeferred(m: DeferredEntry, team: TeamBot[]): Promise<DeferredWrite> {
  if (!TEAM_MSG_ID_RE.test(m.id)) return { ok: false, reason: 'id inválido' };
  const path = deferredTarget(m.to, team);
  if (!path) return { ok: false, reason: 'destinatário não é da equipe' };
  const block = deferredBlock(m, team);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  return withFileLockAsync(path, async (): Promise<DeferredWrite> => {
    const prev = await current(path);
    if (prev === 'refused') return { ok: false, reason: 'handoff do destinatário recusado' };
    const blocks = prev ? deferredBlocks(prev.text) : [];
    if (blocks.some((b) => b.startsWith(`${DEFERRED_OPEN}${m.id} -->`))) return { ok: true, path };
    if (!prev || blocks.length < MAX_DEFERRED_BLOCKS) {
      const sep = prev && prev.text.length && !prev.text.endsWith('\n') ? '\n' : '';
      await appendFile(path, `${sep}${prev?.text.length ? '\n' : ''}${block}`, { encoding: 'utf8', mode: 0o600 });
    } else {
      let text = prev.text;
      for (const old of blocks.slice(0, blocks.length - MAX_DEFERRED_BLOCKS + 1)) text = text.replace(old, '');
      const tmp = `${path}.${process.pid}.tmp`;
      await writeFile(tmp, `${text.replace(/\n*$/, '\n')}\n${block}`, { encoding: 'utf8', mode: 0o600 });
      await rename(tmp, path);
    }
    if (prev) await utimes(path, prev.atime, prev.mtime).catch(() => {});
    return { ok: true, path };
  });
}
