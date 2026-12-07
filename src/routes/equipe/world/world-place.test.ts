import { describe, it, expect } from 'vitest';
import { homeHouse, placeOf, slotIndex, type PlaceBot } from './world-place';

const houses = new Set(['deck', 'servidores', 'prefeitura', 'estudio', 'banco']);
const bot = (over: Partial<PlaceBot> = {}): PlaceBot => ({ id: 'otto', mode: 'idle', meeting: false, onBreak: false, home: 'deck', sector: 'engineering', ...over });

describe('homeHouse', () => {
  it('prefers the explicit home, then the project, then the sector office', () => {
    expect(homeHouse({ home: 'deck', project: 'banco', sector: 'growth' }, houses)).toBe('deck');
    expect(homeHouse({ home: 'nope', project: 'banco', sector: 'growth' }, houses)).toBe('banco');
    expect(homeHouse({ sector: 'growth' }, houses)).toBe('estudio');
  });
  it('is null for a bot without house or mapped sector', () => {
    expect(homeHouse({}, houses)).toBeNull();
    expect(homeHouse({ sector: 'engineering' }, houses)).toBeNull();
  });
});

describe('placeOf', () => {
  it('sends a running turn to the office of its sector', () => {
    expect(placeOf(bot({ mode: 'working', sector: 'growth' }), houses)).toEqual({ kind: 'office', house: 'estudio' });
  });
  it('keeps an engineering bot working in its own house', () => {
    expect(placeOf(bot({ mode: 'working' }), houses)).toEqual({ kind: 'office', house: 'deck' });
  });
  it('sends an idle bot to its own house', () => {
    expect(placeOf(bot(), houses)).toEqual({ kind: 'house', house: 'deck' });
  });
  it('sends an idle bot on its plaza break to the square', () => {
    expect(placeOf(bot({ onBreak: true }), houses)).toEqual({ kind: 'square' });
  });
  it('puts a bot waiting for the human on the bench', () => {
    expect(placeOf(bot({ mode: 'waiting' }), houses)).toEqual({ kind: 'bench' });
  });
  it('puts a bot talking to another bot in the meeting room, over any other state', () => {
    expect(placeOf(bot({ meeting: true, mode: 'working' }), houses)).toEqual({ kind: 'meeting' });
    expect(placeOf(bot({ meeting: true, mode: 'waiting' }), houses)).toEqual({ kind: 'meeting' });
  });
  it('keeps a homeless bot on the square unless it waits or meets', () => {
    const homeless = bot({ id: 'maria-e2e', home: undefined, sector: undefined });
    expect(placeOf(homeless, houses)).toEqual({ kind: 'square' });
    expect(placeOf({ ...homeless, mode: 'working' }, houses)).toEqual({ kind: 'square' });
    expect(placeOf({ ...homeless, mode: 'waiting' }, houses)).toEqual({ kind: 'bench' });
  });
});

describe('slotIndex', () => {
  it('is stable regardless of the order the mates arrive in', () => {
    expect(slotIndex('b', ['c', 'a'], 4)).toBe(slotIndex('b', ['a', 'c'], 4));
  });
  it('gives distinct slots to distinct bots while slots last, then wraps', () => {
    const ids = ['a', 'b', 'c'];
    expect(ids.map((id) => slotIndex(id, ids, 3))).toEqual([0, 1, 2]);
    expect(ids.map((id) => slotIndex(id, ids, 2))).toEqual([0, 1, 0]);
  });
  it('is -1 without slots', () => {
    expect(slotIndex('a', ['a'], 0)).toBe(-1);
  });
});
