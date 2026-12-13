import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

vi.mock('./incidents', () => ({ recordIncident: vi.fn() }));

import { pendingDir, ownerId } from './pending-store';
import { enqueuePending, takePendingBatch } from './pending';
import { recoverPending } from './pending-recover';
import { recordIncident } from './incidents';
import { parkedView, loadParked, clearParked } from './parked';

const DEAD = '999999999-1';
const script = new URL('../../scripts/pending-live.sh', import.meta.url).pathname;
const live = () => execFileSync('bash', [script], { env: { ...process.env }, encoding: 'utf8' }).trim();
const dead = (items: object[]) => {
  mkdirSync(pendingDir(), { recursive: true });
  writeFileSync(join(pendingDir(), `${DEAD}.json`), JSON.stringify({ s1: items }));
};

beforeEach(() => {
  while (takePendingBatch('s1')) { /* empty */ }
  rmSync(pendingDir(), { recursive: true, force: true });
  clearParked('s1', 'admin');
});

describe('in-turn queue on disk', () => {
  it('mirrors this process queue (0600, no ws) and removes the file on dispatch', () => {
    enqueuePending('s1', { ws: {} as never, prompt: 'oi', msgId: 'm1' });
    const path = join(pendingDir(), `${ownerId()}.json`);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(path, 'utf8')).s1[0]).toEqual({ prompt: 'oi', msgId: 'm1', qid: 'm1', at: expect.any(Number) });
    takePendingBatch('s1');
    expect(existsSync(path)).toBe(false);
  });

  it('leaves a live process queue alone', () => {
    enqueuePending('s1', { ws: null, prompt: 'oi' });
    expect(recoverPending()).toBe(0);
    expect(parkedView()).toHaveLength(0);
  });

  it('moves a dead process queue to the parked one once, with its params', () => {
    const params = { botId: 'b1', profile: 'restricted', disallowedSkills: ['x'], teamHop: 2, appendSystemPrompt: 'p', botSide: true };
    dead([{ prompt: 'um', qid: 'team-1', ...params }, { prompt: 'dois', qid: 'team-2' }]);
    expect(recoverPending()).toBe(2);
    expect(recoverPending()).toBe(0);
    expect(parkedView().map((x) => x.id)).toEqual(['team-1', 'team-2']);
    expect(loadParked().s1[0]).toMatchObject(params);
    expect(readdirSync(pendingDir())).toEqual([]);
  });

  it('keeps a refused item for 7 days, then discards it with an incident', () => {
    const huge = 'x'.repeat(2_000_000);
    dead([{ prompt: huge, qid: 'new', at: Date.now() }, { prompt: huge, qid: 'old', at: Date.now() - 8 * 24 * 60 * 60_000 }]);
    expect(recoverPending()).toBe(0);
    const [name] = readdirSync(pendingDir());
    const kept = JSON.parse(readFileSync(join(pendingDir(), name), 'utf8')).s1;
    expect(kept.map((x: { qid: string }) => x.qid)).toEqual(['new']);
    expect(recordIncident).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining('discarded after 7 days') }));
  });

  it('does not duplicate an item parked before a crash mid-recovery', () => {
    dead([{ prompt: 'um', qid: 'team-1' }]);
    recoverPending();
    dead([{ prompt: 'um', qid: 'team-1' }]);
    recoverPending();
    expect(parkedView()).toHaveLength(1);
  });
});

describe('a corrupt queue file', () => {
  it('records the incident without quoting its content', () => {
    mkdirSync(pendingDir(), { recursive: true });
    writeFileSync(join(pendingDir(), `${DEAD}.json`), '{"s1": segredo da conversa');
    vi.mocked(recordIncident).mockClear();
    recoverPending();
    const detail = vi.mocked(recordIncident).mock.calls[0]?.[0].detail ?? '';
    expect(detail).toContain('invalid-json');
    expect(detail).not.toContain('segredo');
  });
});

describe('scripts/pending-live.sh (deploy condition)', () => {
  it('is empty with no queue or only a dead owner', () => {
    expect(live()).toBe('');
    dead([{ prompt: 'um' }]);
    expect(live()).toBe('');
  });

  it('reports a live owner queue', () => {
    enqueuePending('s1', { ws: null, prompt: 'oi' });
    expect(live()).toContain(`${ownerId()}.json`);
  });

  it('is wired into deploy-when-idle.sh through box-busy.sh', () => {
    const busy = readFileSync(new URL('../../scripts/box-busy.sh', import.meta.url).pathname, 'utf8');
    expect(busy).toContain('pending-live.sh');
    const src = readFileSync(new URL('../../scripts/deploy-when-idle.sh', import.meta.url).pathname, 'utf8');
    expect(src).toContain('BUSY=${BOX_BUSY:-$REPO/scripts/box-busy.sh}');
    expect(src).toContain('out=$(bash "$BUSY" 2>&1)');
    expect(src).toContain('if box_busy; then');
  });
});
