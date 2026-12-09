import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BLOCKER_ID_RE, BLOCKER_LIMITS } from '../../shared/blockers';
import { addBlocker, blockersFile, closeBlocker, readBlockers } from './store';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'blockers-')); process.env.COCKPIT_BLOCKERS = join(dir, 'blockers.json'); });
afterEach(() => { delete process.env.COCKPIT_BLOCKERS; rmSync(dir, { recursive: true, force: true }); });

describe('blocker store', () => {
  it('adds, lists and closes, writing a private file with no leftovers', () => {
    const { blocker, created } = addBlocker({ owner: 'Ada', text: '  approve\nthe PR  ' }, 5);
    expect(created).toBe(true);
    expect(blocker.id).toMatch(BLOCKER_ID_RE);
    expect(readBlockers()).toEqual([{ id: blocker.id, owner: 'Ada', text: 'approve the PR', at: 5 }]);
    if (process.platform !== 'win32') expect(statSync(blockersFile()).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(['blockers.json']);
    closeBlocker(blocker.id);
    expect(readBlockers()).toEqual([]);
  });

  it('keeps one item for a repeated request', () => {
    const first = addBlocker({ owner: 'Ada', text: 'x' });
    const again = addBlocker({ owner: 'Ada', text: 'x' });
    expect(again).toEqual({ blocker: first.blocker, created: false });
    expect(readBlockers()).toHaveLength(1);
  });

  it('bounds text, owner and item count', () => {
    expect(() => addBlocker({ owner: 'Ada', text: 'a'.repeat(BLOCKER_LIMITS.text + 1) })).toThrow(/text/);
    expect(() => addBlocker({ owner: 'a'.repeat(BLOCKER_LIMITS.owner + 1), text: 'x' })).toThrow(/owner/);
    expect(() => addBlocker({ owner: 'Ada', text: '   ' })).toThrow(/text/);
    for (let i = 0; i < BLOCKER_LIMITS.items; i++) addBlocker({ owner: 'Ada', text: `t${i}` });
    expect(() => addBlocker({ owner: 'Ada', text: 'one more' })).toThrow(/too many/);
  });

  it('rejects malformed and unknown ids', () => {
    expect(() => closeBlocker('../etc')).toThrow(/invalid/);
    expect(() => closeBlocker(42)).toThrow(/invalid/);
    expect(() => closeBlocker('abcdefabcdef')).toThrow(/no open/);
  });

  it('never reads a corrupted file as empty', () => {
    writeFileSync(blockersFile(), '{oops');
    expect(() => readBlockers()).toThrow(/corrupted/);
    expect(() => closeBlocker('abcdefabcdef')).toThrow(/corrupted/);
    expect(readFileSync(blockersFile(), 'utf8')).toBe('{oops');
  });

  it.each(['{oops', '{"not":"a list"}'])('on add, keeps the corrupted file %s aside and warns in the list', (raw) => {
    writeFileSync(blockersFile(), raw);
    const result = addBlocker({ owner: 'Ada', text: 'x' }, 7);
    expect(result).toMatchObject({ created: true, backup: `${blockersFile()}.corrupt-7` });
    expect(readFileSync(`${blockersFile()}.corrupt-7`, 'utf8')).toBe(raw);
    expect(readBlockers()).toMatchObject([{ owner: 'Deck', text: expect.stringContaining('blockers.json.corrupt-7') }, { owner: 'Ada', text: 'x' }]);
    expect(addBlocker({ owner: 'Ada', text: 'y' }).backup).toBeUndefined();
  });
});
