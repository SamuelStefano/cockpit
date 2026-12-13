import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlannerTask } from '../../shared/planner';
import { setGhForTest } from '../github/prs';
import { _resetPrStates, PR_STATE_MAX_REFS, PR_STATE_TTL_MS, plannerPrStates } from './pr-states';

const T = (description: string): PlannerTask => ({ id: 't1', title: 't', description, links: [], difficulty: 1, column: 'today', order: 1, createdAt: 1, updatedAt: 1 });
let calls: string[] = [];
const fake = (answer: (path: string) => string) => setGhForTest(async (args) => { calls.push(args[1]); return answer(args[1]); });

beforeEach(() => { calls = []; _resetPrStates(); });
afterEach(() => setGhForTest(null));

describe('plannerPrStates', () => {
  it('caches by ref, keeps merged forever and re-asks open after the TTL', async () => {
    fake((p) => (p.endsWith('/1') ? 'merged\n' : 'open\n'));
    const tasks = [T('a/b#1 a/b#2'), T('a/b#1')];
    expect(await plannerPrStates(tasks, 0)).toEqual({ 'a/b#1': 'merged', 'a/b#2': 'open' });
    await plannerPrStates(tasks, 1);
    expect(calls).toHaveLength(2);
    await plannerPrStates(tasks, PR_STATE_TTL_MS + 1);
    expect(calls.slice(2)).toEqual(['repos/a/b/pulls/2']);
  });

  it('omits failed lookups without retrying inside the TTL', async () => {
    fake(() => { throw new Error('HTTP 404'); });
    expect(await plannerPrStates([T('a/b#1')], 0)).toEqual({});
    await plannerPrStates([T('a/b#1')], 1);
    expect(calls).toHaveLength(1);
  });

  it('bounds the number of refs', async () => {
    fake(() => 'open');
    await plannerPrStates([T(Array.from({ length: PR_STATE_MAX_REFS + 10 }, (_, i) => `a/b#${i + 1}`).join(' '))], 0);
    expect(calls).toHaveLength(PR_STATE_MAX_REFS);
  });
});
