import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VillageActions } from './world-actions';
import { playerSeats } from './world-sit';
import { buildLayout, standPoint } from './world-v2-layout';
import type { Pt, V2Map } from './world-v2-check';

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;
const layout = buildLayout(map);
const bench = layout.benches[0]!;
const start = standPoint(map, bench.entry);
const sign = { x: 500, y: 500, title: 't', lines: ['l'] };

function setup() {
  const avatar = { ...start, setPosition(x: number, y: number) { this.x = x; this.y = y; } };
  const taken: Pt[] = [];
  return { avatar, taken, actions: new VillageActions(map, [sign], playerSeats(layout), avatar, () => taken) };
}

describe('village actions', () => {
  it('sits and stands back on the walkable spot', () => {
    const { avatar, actions } = setup();
    expect(actions.interact()).toBe(true);
    expect(actions.seat?.tile).toEqual(bench.tile);
    expect(actions.interact()).toBe(true);
    expect({ x: avatar.x, y: avatar.y }).toEqual(start);
  });

  it('stands on the landing spot chosen for the return point', () => {
    const { avatar } = setup();
    const actions = new VillageActions(map, [sign], playerSeats(layout), avatar, () => [], (back) => ({ x: back.x + 32, y: back.y }));
    actions.interact();
    actions.interact();
    expect({ x: avatar.x, y: avatar.y }).toEqual({ x: start.x + 32, y: start.y });
  });

  it('gives the seat up when a bot takes it', () => {
    const { avatar, taken, actions } = setup();
    actions.interact();
    taken.push(actions.seat!.tile);
    actions.step();
    expect(actions.seat).toBeNull();
    expect({ x: avatar.x, y: avatar.y }).toEqual(start);
  });

  it('opens a sign and closes it when the avatar walks away', () => {
    const { avatar, actions } = setup();
    avatar.setPosition(sign.x, sign.y + 20);
    actions.interact();
    expect(actions.reading).toBe(sign);
    avatar.setPosition(sign.x + 100, sign.y);
    actions.step();
    expect(actions.reading).toBeNull();
  });

  it('does nothing with nothing around', () => {
    const { avatar, actions } = setup();
    avatar.setPosition(16, 16);
    expect(actions.interact()).toBe(false);
  });
});
