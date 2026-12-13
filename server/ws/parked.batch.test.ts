import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { rmSync } from 'node:fs';

const dir = vi.hoisted(() => {
  const path = `${process.env.TMPDIR ?? '/tmp'}/deck-batch-${process.pid}-${Date.now()}`;
  process.env.COCKPIT_PARKED = `${path}/parked.json`;
  return path;
});
vi.mock('../engine/triage', () => ({ killSideRuns: vi.fn(), killSideRunsFor: vi.fn() }));

import { addParked, editParked, loadParked, shiftParked, unshiftParked, clearParked, type ParkedItem } from './parked';

afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => clearParked('s', 'admin'));

const add = (prompt: string, extra: Partial<ParkedItem> = {}) => (addParked('s', { prompt, teamMsg: true, teamHop: 1, botId: 'b', ...extra }) as { id: string }).id;
const left = () => (loadParked().s ?? []).map((x) => x.prompt);

describe('shiftParked — bot messages', () => {
  it('takes the consecutive run as one item with the highest hop', () => {
    const first = add('um', { teamHop: 2 });
    add('dois', { teamHop: 4 });
    add('humano', { teamMsg: undefined, teamHop: undefined });
    add('três');
    expect(shiftParked('s')).toMatchObject({ id: first, prompt: 'um\n\ndois', teamHop: 4, teamMsg: true });
    expect(left()).toEqual(['humano', 'três']);
    expect(shiftParked('s')!.prompt).toBe('humano');
  });

  it('a requeued batch comes back whole, once, and ahead of the rest', () => {
    add('um');
    add('dois');
    add('humano', { teamMsg: undefined });
    const batch = shiftParked('s')!;
    unshiftParked('s', batch, false);
    unshiftParked('s', batch, false);
    expect(left()).toEqual(['um\n\ndois', 'humano']);
  });

  it.each([{ resumeId: 'other' }, { model: 'opus' }, { botSide: true }, { allowWorkflow: true }, { disallowedSkills: ['x'] }, { teamHop: undefined }, { held: true }])('splits on %o', (diff) => {
    add('um');
    add('dois', diff);
    expect(shiftParked('s')!.prompt).toBe('um');
    expect(left()).toEqual(['dois']);
  });

  it('an item the human rewrote is no longer batched', () => {
    add('um');
    editParked('s', add('dois'), 'editado');
    expect(shiftParked('s')!.prompt).toBe('um');
  });

  it('respects the byte cap', () => {
    for (let i = 0; i < 6; i++) add('x'.repeat(8000));
    shiftParked('s');
    expect(left()).toHaveLength(2);
  });
});
