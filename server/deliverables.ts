import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import type { BotFile } from '../shared/protocol';
import { MAX_BOT_FILE_BYTES, MAX_DEPTH, MAX_LIST, mimeOf, unsafeRelPath, type BotFileRead } from './team-files';

// Read-only view of the box's ~/entregas. The root is fixed here: no client value
// ever picks it, and no error message carries it.
const deliverablesRoot = () => join(homedir(), 'entregas');

const hidden = (path: string) => path.split(/[\\/]/).some((s) => !s || s.startsWith('.'));

// null = no folder yet. A symlinked root would turn any directory into "entregas".
async function openRoot(): Promise<string | null | { error: string }> {
  const dir = deliverablesRoot();
  try {
    const st = await lstat(dir);
    if (!st.isDirectory()) return { error: '~/entregas não é uma pasta comum' };
    return await realpath(dir);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : { error: 'não foi possível abrir ~/entregas' };
  }
}

export async function listDeliverables(): Promise<BotFile[] | { error: string }> {
  const root = await openRoot();
  if (root === null) return [];
  if (typeof root !== 'string') return root;
  const out: BotFile[] = [];
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    let names: string[];
    try { names = await readdir(dir); } catch { return; }
    for (const name of names) {
      if (out.length >= MAX_LIST) return;
      if (name.startsWith('.')) continue;
      const full = join(dir, name);
      const relPath = rel ? `${rel}/${name}` : name;
      const st = await lstat(full).catch(() => null);
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (depth < MAX_DEPTH) await walk(full, relPath, depth + 1); continue; }
      if (st.isFile()) out.push({ path: relPath, size: st.size, mtime: st.mtimeMs });
    }
  };
  await walk(root, '', 0);
  return out.sort((a, b) => b.mtime - a.mtime);
}

export async function readDeliverable(rel: unknown): Promise<BotFileRead> {
  if (unsafeRelPath(rel)) return { error: 'caminho inválido' };
  const path = rel as string;
  if (hidden(path) || path.split(/[\\/]/).length - 1 > MAX_DEPTH) return { error: 'caminho inválido' };
  const root = await openRoot();
  if (root === null) return { error: 'arquivo não encontrado' };
  if (typeof root !== 'string') return root;
  try {
    const real = await realpath(resolve(root, path));
    if (!real.startsWith(root + sep)) return { error: 'caminho inválido' };
    // Checked again after realpath: a plain-named symlink must not reach a dotfile.
    if (hidden(real.slice(root.length + 1))) return { error: 'caminho inválido' };
    const st = await stat(real);
    if (!st.isFile()) return { error: 'não é um arquivo' };
    if (st.size > MAX_BOT_FILE_BYTES) return { error: 'arquivo passa de 10MB' };
    const buf = await readFile(real);
    if (buf.length > MAX_BOT_FILE_BYTES) return { error: 'arquivo passa de 10MB' };
    return { path, mime: mimeOf(real), size: buf.length, mtime: st.mtimeMs, dataB64: buf.toString('base64') };
  } catch {
    return { error: 'arquivo não encontrado' };
  }
}
