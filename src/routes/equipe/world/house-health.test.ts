import { describe, expect, it } from 'vitest';
import type { RondaItem } from '../../../../shared/ronda';
import { houseResolver, itemHouse, projectHealth } from './house-health';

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
    expect(projectHealth([q('a'), hop('b')], houseOf).p1?.tone).toBe('red');
    expect(projectHealth([hop('b'), q('a')], houseOf).p1?.tone).toBe('red');
  });

  it('ignores items with no house', () => {
    const items: RondaItem[] = [q('ghost'), { kind: 'pause', key: 'pause', by: null, since: 1 }, { kind: 'task', key: 't:1', taskId: '1', since: 1 }];
    expect(projectHealth(items, houseOf)).toEqual({});
    expect(itemHouse(items[1]!, houseOf)).toBeNull();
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
