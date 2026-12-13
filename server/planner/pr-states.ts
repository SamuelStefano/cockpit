import type { PlannerTask } from '../../shared/planner';
import { PR_KEY_RE, taskPrRefs, type PlannerPrStates } from '../../shared/planner-prs';
import type { PrState } from '../../shared/prs';
import { runGh } from '../github/prs';

export const PR_STATE_TTL_MS = 5 * 60_000;
export const PR_STATE_MAX_REFS = 60;
const PARALLEL = 4;

interface Entry { at: number; state: PrState | null }
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<PrState | null>>();

export function _resetPrStates(): void { cache.clear(); inflight.clear(); }

// A merge is final; open, closed and failed lookups are asked again after the TTL.
const fresh = (e: Entry, now: number) => e.state === 'merged' || now - e.at < PR_STATE_TTL_MS;

async function fetchState(key: string): Promise<PrState | null> {
  const m = PR_KEY_RE.exec(key);
  if (!m) return null;
  try {
    const out = (await runGh(['api', `repos/${m[1]}/${m[2]}/pulls/${m[3]}`, '--jq', 'if .merged_at then "merged" else .state end'])).trim();
    return out === 'open' || out === 'merged' || out === 'closed' ? out : null;
  } catch {
    return null;
  }
}

function lookup(key: string, now: number): Promise<PrState | null> {
  const hit = cache.get(key);
  if (hit && fresh(hit, now)) return Promise.resolve(hit.state);
  let p = inflight.get(key);
  if (!p) {
    p = fetchState(key).then((state) => { cache.set(key, { at: now, state }); return state; }).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

export async function plannerPrStates(tasks: PlannerTask[], now = Date.now()): Promise<PlannerPrStates> {
  const ordered = [...tasks].sort((a, b) => Number(a.column === 'done') - Number(b.column === 'done') || b.updatedAt - a.updatedAt);
  const keys = [...new Set(ordered.flatMap(taskPrRefs))].slice(0, PR_STATE_MAX_REFS);
  const out: PlannerPrStates = {};
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < keys.length) {
      const key = keys[next++];
      const state = await lookup(key, now);
      if (state) out[key] = state;
    }
  }));
  return out;
}
