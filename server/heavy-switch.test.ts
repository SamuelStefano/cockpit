import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { heavySwitchFile, readHeavyPause, writeHeavyPause } from './heavy-switch';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'hs-')); process.env.COCKPIT_HEAVY_SWITCH = join(dir, 'switch.json'); });
afterEach(() => { delete process.env.COCKPIT_HEAVY_SWITCH; rmSync(dir, { recursive: true, force: true }); });

describe('heavy switch', () => {
  it('is available by default and persists the pause', () => {
    expect(readHeavyPause()).toBeNull();
    writeHeavyPause('machine');
    expect(readHeavyPause()).toBe('machine');
    writeHeavyPause(null);
    expect(readHeavyPause()).toBeNull();
  });
  it('stays paused when the file is unreadable', () => {
    writeFileSync(heavySwitchFile(), '{broken');
    expect(readHeavyPause()).toBe('owner');
  });
});
