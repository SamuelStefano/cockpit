import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { VillageActions } from './world-actions';
import { nearestPc, pcAt, readPcs, type WorldPc } from './world-pcs';
import { playerSeats } from './world-sit';
import { readSigns } from './world-signs';
import { buildLayout, standPoint } from './world-v2-layout';
import type { Pt, V2Map } from './world-v2-check';

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;
const layout = buildLayout(map);
const pcs = readPcs(map);

const standBy = (pc: WorldPc): Pt | undefined => [...layout.reach]
  .map((i) => standPoint(map, { x: i % map.width, y: Math.floor(i / map.width) }))
  .find((p) => nearestPc(map, p, [pc]) !== null);

const setup = (from: Pt) => {
  const avatar = { ...from, setPosition(x: number, y: number) { this.x = x; this.y = y; } };
  const use = vi.fn();
  const actions = new VillageActions(map, readSigns(map), playerSeats(layout), avatar, () => [], undefined, { list: pcs, use });
  return { actions, use };
};

describe('village computers', () => {
  it('reads every computer drawn on the map', () => {
    expect(pcs.length).toBeGreaterThanOrEqual(36);
  });

  it('lets the avatar walk up to every computer', () => {
    expect(pcs.filter((pc) => !standBy(pc)).map((pc) => pc.tile)).toEqual([]);
  });

  it('offers the computer on the key next to every one of them, even beside its chair', () => {
    for (const pc of pcs) {
      const { actions, use } = setup(standBy(pc)!);
      expect(actions.offer()?.kind).toBe('pc');
      expect(actions.interact()).toBe(true);
      expect(use).toHaveBeenCalledTimes(1);
      expect(actions.busy).toBe(false);
    }
  });

  it('still sits on a chair tapped next to a computer', () => {
    const seat = playerSeats(layout).find((s) => nearestPc(map, s, pcs))!;
    const { actions, use } = setup({ x: seat.x, y: seat.y });
    expect(actions.tap({ x: seat.x, y: seat.y - 10 }, false)).toBe(true);
    expect(actions.seat?.tile).toEqual(seat.tile);
    expect(use).not.toHaveBeenCalled();
  });

  it('hits a computer by its drawn frame only', () => {
    const pc = pcs[0]!;
    expect(pcAt({ x: pc.x + 16, y: pc.y + 16 }, pcs)).toEqual(pc);
    expect(pcAt({ x: -5, y: -5 }, pcs)).toBeNull();
  });
});
