import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEPLOY_HOLD_MAX_MS, deployHoldUntil, isBotOriginated, isDeployHeld } from './deploy-hold';

const dir = mkdtempSync(join(tmpdir(), 'deck-deploy-hold-'));
const file = join(dir, 'deploy-hold.json');
const NOW = 1_800_000_000_000;
const hold = (body: unknown) => writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));

describe('deploy hold state', () => {
  beforeEach(() => { process.env.COCKPIT_DEPLOY_HOLD_FILE = file; delete process.env.DECK_DEPLOY_HOLD; rmSync(file, { force: true }); });
  afterEach(() => { delete process.env.COCKPIT_DEPLOY_HOLD_FILE; delete process.env.DECK_DEPLOY_HOLD; });

  it('holds until the deadline written in the file', () => {
    hold({ until: NOW + 5 * 60_000 });
    expect(deployHoldUntil(NOW)).toBe(NOW + 5 * 60_000);
    expect(isDeployHeld(NOW)).toBe(true);
  });

  it('an expired deadline reads as released, with the file still there (dead script)', () => {
    hold({ until: NOW - 1 });
    expect(isDeployHeld(NOW)).toBe(false);
    hold({ until: NOW });
    expect(isDeployHeld(NOW)).toBe(false);
  });

  it('a deadline absurdly far ahead reads as released', () => {
    hold({ until: NOW + DEPLOY_HOLD_MAX_MS + 5 * 60_000 });
    expect(isDeployHeld(NOW)).toBe(false);
  });

  it('no file, a torn file or a bad deadline read as released', () => {
    expect(isDeployHeld(NOW)).toBe(false);
    hold('{"until": 18');
    expect(isDeployHeld(NOW)).toBe(false);
    hold({ until: 'amanhã' });
    expect(isDeployHeld(NOW)).toBe(false);
    hold(null);
    expect(isDeployHeld(NOW)).toBe(false);
  });

  it('DECK_DEPLOY_HOLD=0 ignores any hold', () => {
    hold({ until: NOW + 60_000 });
    process.env.DECK_DEPLOY_HOLD = '0';
    expect(isDeployHeld(NOW)).toBe(false);
  });

  it('only team turns count as bot-originated', () => {
    expect(isBotOriginated({})).toBe(false);
    expect(isBotOriginated({ teamHop: 1 })).toBe(true);
    expect(isBotOriginated({ teamMsg: true })).toBe(true);
  });
});
