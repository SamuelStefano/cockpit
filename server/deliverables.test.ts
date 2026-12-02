import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = vi.hoisted(() => ({ dir: '' }));
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home.dir }));

import { listDeliverables, readDeliverable } from './deliverables';
import { MAX_BOT_FILE_BYTES } from './team-files';

let base: string;
let root: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'entregas-'));
  home.dir = join(base, 'home');
  root = join(home.dir, 'entregas');
  mkdirSync(join(root, 'sub'), { recursive: true });
  mkdirSync(join(base, 'outside'));
  writeFileSync(join(base, 'outside', 'secret.txt'), 'secret');
  writeFileSync(join(home.dir, 'private.txt'), 'private');
  writeFileSync(join(root, 'sub', 'a.md'), 'ok');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const paths = async () => {
  const r = await listDeliverables();
  if ('error' in r) throw new Error(r.error);
  return r.map((f) => f.path);
};

describe('deliverables', () => {
  it('lists and reads a file', async () => {
    expect(await paths()).toEqual(['sub/a.md']);
    expect(await readDeliverable('sub/a.md')).toMatchObject({ mime: 'text/markdown', dataB64: Buffer.from('ok').toString('base64') });
  });

  it('missing folder is empty, not an error', async () => {
    rmSync(root, { recursive: true });
    expect(await listDeliverables()).toEqual([]);
    expect(await readDeliverable('sub/a.md')).toEqual({ error: 'arquivo não encontrado' });
  });

  it('refuses traversal, absolute, NUL, dot segments and non-strings', async () => {
    for (const p of ['../private.txt', 'sub/../../private.txt', 'sub\\..\\..\\private.txt', join(home.dir, 'private.txt'), '/etc/passwd', 'sub/a.md\0', './sub/a.md', 'sub//a.md', '', 42, undefined]) {
      expect(await readDeliverable(p)).toEqual({ error: 'caminho inválido' });
    }
  });

  it('neither lists nor reads dotfiles, even through a plain-named link', async () => {
    writeFileSync(join(root, '.env'), 'k');
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, '.git', 'config'), 'k');
    symlinkSync(join(root, '.env'), join(root, 'plain.txt'));
    expect(await paths()).toEqual(['sub/a.md']);
    for (const p of ['.env', '.git/config', 'plain.txt']) expect(await readDeliverable(p)).toEqual({ error: 'caminho inválido' });
  });

  it('skips and refuses file and dir symlinks pointing outside', async () => {
    symlinkSync(join(base, 'outside', 'secret.txt'), join(root, 'link.txt'));
    symlinkSync(join(base, 'outside'), join(root, 'linkdir'));
    expect(await paths()).toEqual(['sub/a.md']);
    for (const p of ['link.txt', 'linkdir/secret.txt']) expect(await readDeliverable(p)).toEqual({ error: 'caminho inválido' });
  });

  it('refuses a symlinked root without leaking the home path', async () => {
    rmSync(root, { recursive: true });
    symlinkSync(join(base, 'outside'), root);
    const list = await listDeliverables();
    const read = await readDeliverable('secret.txt');
    expect(list).toEqual({ error: '~/entregas não é uma pasta comum' });
    expect(read).toEqual(list);
  });

  it('keeps the size, count and depth limits', async () => {
    writeFileSync(join(root, 'big.bin'), '');
    truncateSync(join(root, 'big.bin'), MAX_BOT_FILE_BYTES + 1);
    expect(await readDeliverable('big.bin')).toEqual({ error: 'arquivo passa de 10MB' });
    mkdirSync(join(root, '1/2/3/4/5'), { recursive: true });
    writeFileSync(join(root, '1/2/3/4/5/deep.txt'), 'x');
    expect(await paths()).not.toContain('1/2/3/4/5/deep.txt');
    expect(await readDeliverable('1/2/3/4/5/deep.txt')).toEqual({ error: 'caminho inválido' });
    for (let i = 0; i < 510; i++) writeFileSync(join(root, `f${i}.txt`), 'x');
    expect(await paths()).toHaveLength(500);
  });
});
