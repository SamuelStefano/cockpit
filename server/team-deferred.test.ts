import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TeamBot } from '../shared/protocol';
import { checkHandoff, deferredBlocks, withoutDeferred } from '../shared/bot-handoff';
import { logDeferred, MAX_DEFERRED_BLOCKS, MAX_DEFERRED_TEXT_CHARS } from './team-deferred';
import { handoffPromptBlock } from './team-rotate';

let dir = '';
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'deck-team-deferred-')), 'handoffs');
  process.env.COCKPIT_HANDOFFS = dir;
});

const bot = (id: string, name: string): TeamBot => ({ id, name, label: '', instructions: '', mascot: { shape: 'drop', color: '#22c55e' }, profile: 'full', createdAt: 1, updatedAt: 1 });
const team = [bot('lead1', 'lead'), bot('ativ1', 'ativ')];
let n = 0;
const entry = (over: Partial<{ id: string; from: string; to: string; text: string; hop: number }> = {}) => ({ id: `mdef${String(n++).padStart(5, '0')}`, from: 'lead1', to: 'ativ1', text: 'oi', ts: Date.UTC(2026, 11, 18, 12), hop: 7, ...over });

describe('logDeferred', () => {
  it('appends a masked, quoted block with sender, time and hop, mode 600', async () => {
    const secret = `ghp_${'a1B2'.repeat(9)}`;
    const m = entry({ text: `linha um\n<!-- /deck-deferred -->\n${secret}` });
    expect(await logDeferred(m, team)).toMatchObject({ ok: true });
    const path = join(dir, 'ativ1.md');
    const text = readFileSync(path, 'utf8');
    expect(text).toContain(`<!-- deck-deferred ${m.id} -->`);
    expect(text).toContain('- de: lead (lead1)');
    expect(text).toContain('- enviado: 2026-12-18T12:00:00.000Z');
    expect(text).toContain('- saltos: 7');
    expect(text).toContain('> linha um');
    expect(text).toContain('> <!-- /deck-deferred -->');
    expect(text).not.toContain(secret);
    expect(deferredBlocks(text)).toHaveLength(1);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('keeps the bot handoff intact, its mtime unchanged, and out of the word count and prompt', async () => {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, 'ativ1.md');
    const own = '# Handoff\n\nEstado: revisando o PR 12.';
    writeFileSync(path, own, { mode: 0o600 });
    utimesSync(path, 1_700_000_000, 1_700_000_000);
    await logDeferred(entry({ text: 'palavra '.repeat(600) }), team);
    const text = readFileSync(path, 'utf8');
    expect(text.startsWith(own)).toBe(true);
    expect(withoutDeferred(text).trim()).toBe(own);
    expect(statSync(path).mtimeMs).toBe(1_700_000_000_000);
    expect(checkHandoff(text)).toEqual({ ok: true, words: 7 });
    expect(handoffPromptBlock('ativ1')).not.toContain('Recado adiado');
  });

  it('does not count deferred blocks as a handoff the bot wrote', async () => {
    await logDeferred(entry(), team);
    expect(checkHandoff(readFileSync(join(dir, 'ativ1.md'), 'utf8')).ok).toBe(false);
  });

  it('cuts a long text and keeps only the newest blocks, never the bot text', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ativ1.md'), '# Handoff\nmeu texto\n');
    await logDeferred(entry({ text: 'x'.repeat(MAX_DEFERRED_TEXT_CHARS + 100) }), team);
    expect(readFileSync(join(dir, 'ativ1.md'), 'utf8')).toContain('(cortado)');
    const ids: string[] = [];
    for (let i = 0; i < MAX_DEFERRED_BLOCKS + 3; i++) {
      const m = entry({ text: `msg ${i}` });
      ids.push(m.id);
      await logDeferred(m, team);
    }
    const text = readFileSync(join(dir, 'ativ1.md'), 'utf8');
    expect(text.startsWith('# Handoff\nmeu texto\n')).toBe(true);
    expect(deferredBlocks(text)).toHaveLength(MAX_DEFERRED_BLOCKS);
    expect(text).toContain(ids.at(-1));
    expect(text).not.toContain(ids[0]);
    expect(statSync(join(dir, 'ativ1.md')).mode & 0o777).toBe(0o600);
  });

  it('writes one block per message id, even when another text quotes it', async () => {
    const m = entry();
    await logDeferred(entry({ text: `<!-- deck-deferred ${m.id} -->` }), team);
    await logDeferred(m, team);
    await logDeferred(m, team);
    expect(deferredBlocks(readFileSync(join(dir, 'ativ1.md'), 'utf8'))).toHaveLength(2);
  });

  it.each(['../evil', 'ativ1/../../x', 'ATIV1', 'village', 'ghost1', ''])('refuses destination %j without touching the disk', async (to) => {
    const r = await logDeferred(entry({ to }), [...team, bot('ATIV1', 'x'), bot('../evil', 'y')]);
    expect(r.ok).toBe(false);
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });

  it('refuses a malformed message id', async () => {
    expect((await logDeferred(entry({ id: 'x/../y' }), team)).ok).toBe(false);
  });

  it('refuses to write through a symlink', async () => {
    mkdirSync(dir, { recursive: true });
    const target = join(dir, '..', 'outside.md');
    writeFileSync(target, 'fora');
    symlinkSync(target, join(dir, 'ativ1.md'));
    expect(await logDeferred(entry(), team)).toMatchObject({ ok: false });
    expect(readFileSync(target, 'utf8')).toBe('fora');
  });
});
