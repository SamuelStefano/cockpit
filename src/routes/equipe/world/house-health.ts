import type { RondaItem } from '../../../../shared/ronda';
import { homeHouse } from './world-place';
import type { NpcView } from './world-state';

export type HealthTone = 'green' | 'amber' | 'red';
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

export function projectHealth(items: readonly RondaItem[], houseOf: HouseOf): Record<string, HouseHealth> {
  const out: Record<string, HouseHealth> = {};
  for (const item of items) {
    const house = itemHouse(item, houseOf);
    if (!house) continue;
    const cur = out[house] ?? { tone: 'amber' as HealthTone, count: 0 };
    out[house] = { tone: cur.tone === 'red' || URGENT.has(item.kind) ? 'red' : 'amber', count: cur.count + 1 };
  }
  return out;
}
