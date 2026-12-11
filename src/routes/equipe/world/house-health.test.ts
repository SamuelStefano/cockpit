import { describe, expect, it } from 'vitest';
import type { RondaItem } from '../../../../shared/ronda';
import { healthOfHouse, houseResolver, houseTag, itemHouse, projectHealth, withOfflineHouses } from './house-health';

const houseOf = (id: string) => ({ a: 'p1', b: 'p1', c: 'p2' } as Record<string, string>)[id] ?? null;
const q = (agentId: string): RondaItem => ({ kind: 'question', key: `q:${agentId}`, agentId, since: 1 });
const hop = (from: string): RondaItem => ({ kind: 'hop', key: `h:${from}`, msgId: 'm', from, to: 'z', cause: 'hops', resendable: true, since: 1 });

describe('projectHealth', () => {
  it('is empty when nothing waits', () => {
    expect(projectHealth([], houseOf)).toEqual({});
  });

  it('counts per house and goes red on a question or block', () => {
    expect(projectHealth([q('a'), hop('b'), hop('c')], houseOf)).toEqual({ p1: { tone: 'red', count: 2 }, p2: { tone: 'amber', count: 1 } });
  });

  it('keeps red regardless of order', () => {
    expect(projectHealth([q('a'), hop('b')], houseOf)?.p1?.tone).toBe('red');
    expect(projectHealth([hop('b'), q('a')], houseOf)?.p1?.tone).toBe('red');
  });

  it('ignores items with no house', () => {
    const items: RondaItem[] = [q('ghost'), { kind: 'pause', key: 'pause', by: null, since: 1 }, { kind: 'task', key: 't:1', taskId: '1', since: 1 }];
    expect(projectHealth(items, houseOf)).toEqual({});
    expect(itemHouse(items[1]!, houseOf)).toBeNull();
  });
});

describe('unknown health', () => {
  it('has no health while the ronda is not live', () => {
    expect(projectHealth(null, houseOf)).toBeNull();
  });

  it('is unknown without the ok label', () => {
    const h = healthOfHouse(null, 'p1');
    expect(h).toEqual({ tone: 'unknown', count: 0 });
    expect(houseTag(h)).not.toBe('ok');
  });

  it('is ok only when live and nothing waits', () => {
    expect(houseTag(healthOfHouse(projectHealth([], houseOf), 'p1'))).toBe('ok');
    expect(houseTag(healthOfHouse(projectHealth([q('a')], houseOf), 'p1'))).toBe('1');
  });
});

describe('houseResolver', () => {
  it('maps a bot to its project house', () => {
    const of = houseResolver([{ id: 'a', project: 'p1' }, { id: 'x' }], new Set(['p1']));
    expect(of('a')).toBe('p1');
    expect(of('x')).toBeNull();
    expect(of('nope')).toBeNull();
  });
});

describe('withOfflineHouses', () => {
  const houseOf = (id: string) => (id.startsWith('a') ? 'alpha' : 'beta');

  it('marks a house unknown only when every resident is offline', () => {
    const out = withOfflineHouses({}, ['a1', 'a2', 'b1', 'b2'], houseOf, new Set(['a1', 'a2', 'b1']));
    expect(out).toEqual({ alpha: { tone: 'unknown', count: 0 } });
  });

  it('keeps waiting items visible even if the house is offline', () => {
    const out = withOfflineHouses({ alpha: { tone: 'red', count: 1 } }, ['a1'], houseOf, new Set(['a1']));
    expect(out?.alpha).toEqual({ tone: 'red', count: 1 });
  });
});
