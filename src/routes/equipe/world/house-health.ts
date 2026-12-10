import type { RondaItem } from '../../../../shared/ronda';
import { homeHouse } from './world-place';
import type { NpcView } from './world-state';

export type HealthTone = 'green' | 'amber' | 'red' | 'unknown';
export interface HouseHealth { tone: HealthTone; count: number }
export type HouseOf = (agentId: string) => string | null;

export function houseResolver(npcs: readonly Pick<NpcView, 'id' | 'homeV2' | 'project' | 'sector'>[], known: ReadonlySet<string>): HouseOf {
  const byId = new Map(npcs.map((n) => [n.id, n]));
  return (id) => {
    const n = byId.get(id);
    return n ? homeHouse({ home: n.homeV2, project: n.project, sector: n.sector }, known) : null;
  };
}

export function itemHouse(item: RondaItem, houseOf: HouseOf): string | null {
  switch (item.kind) {
    case 'question':
    case 'house-blocked': return houseOf(item.agentId);
    case 'hop': return houseOf(item.from);
    default: return null;
  }
}

const URGENT: ReadonlySet<RondaItem['kind']> = new Set(['question', 'house-blocked']);

export function houseTag(health: HouseHealth): string {
  if (health.tone === 'unknown') return '–';
  return health.count ? String(health.count) : 'ok';
}

export function healthOfHouse(health: Record<string, HouseHealth> | null, id: string): HouseHealth {
  if (!health) return { tone: 'unknown', count: 0 };
  return health[id] ?? { tone: 'green', count: 0 };
}

export function projectHealth(items: readonly RondaItem[] | null, houseOf: HouseOf): Record<string, HouseHealth> | null {
  if (!items) return null;
  const out: Record<string, HouseHealth> = {};
  for (const item of items) {
    const house = itemHouse(item, houseOf);
    if (!house) continue;
    const cur = out[house] ?? { tone: 'amber' as HealthTone, count: 0 };
    out[house] = { tone: cur.tone === 'red' || URGENT.has(item.kind) ? 'red' : 'amber', count: cur.count + 1 };
  }
  return out;
}
