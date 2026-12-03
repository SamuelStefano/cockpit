import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { turnedOff } from './deck-off-marker';

describe('turnedOff', () => {
  it('follows the marker file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deck-marker-'));
    expect(turnedOff(dir)).toBe(false);
    writeFileSync(join(dir, 'off'), '');
    expect(turnedOff(dir)).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
});
