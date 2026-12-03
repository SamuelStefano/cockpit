// The village company panel, readable by every role. Ids, numbers and closed enums
// only: no message text, block reason or question ever enters this payload.
import { VILLAGE_SENDER, type TeamMessage } from './team-messages';

export const PANEL_TIME_ZONE = 'America/Sao_Paulo';
export const PANEL_BLOCKED_WINDOW_MS = 24 * 60 * 60 * 1000;
export const PANEL_BALLOON_WINDOW_MS = 60 * 60 * 1000;
export const PANEL_BLOCKED_CAP = 20;

export type PanelBlockCause = 'paused' | 'hops' | 'budget' | 'other';
export type PanelBalloon = 'asking' | 'blocked' | 'working';
// The role of whoever flipped the switch; null when the file predates the field.
export type PanelPauser = 'admin' | 'student';

export interface PanelPause { paused: boolean; since: number | null; by: PanelPauser | null }
export interface PanelBlockedHop { from: string; to: string; hop: number; cause: PanelBlockCause; at: number }
export interface PanelHouse { agentId: string; balloon: PanelBalloon | null; since: number | null }

export interface VillagePanel {
  clock: { now: number; timeZone: string };
  pause: PanelPause;
  // `total` counts the whole window; `items` keeps the newest ones, oldest first.
  blocked: { total: number; items: PanelBlockedHop[] };
  houses: PanelHouse[];
}

export function blockCause(reason: string | undefined): PanelBlockCause {
  if (reason === 'equipe pausada') return 'paused';
  if (reason?.startsWith('cadeia longa')) return 'hops';
  if (reason?.startsWith('teto de')) return 'budget';
  return 'other';
}

export interface VillagePanelInput {
  agentIds: readonly string[];
  pause: PanelPause;
  log: readonly TeamMessage[];
  // Agent id -> when its open question was asked.
  asking: ReadonlyMap<string, number>;
  working: (agentId: string) => boolean;
  now: number;
}

export function buildVillagePanel(i: VillagePanelInput): VillagePanel {
  const ids = new Set(i.agentIds);
  const known = (id: string) => ids.has(id) || id === VILLAGE_SENDER;
  const blocked = i.log
    .filter((m) => m.status === 'blocked' && i.now - m.ts <= PANEL_BLOCKED_WINDOW_MS && known(m.from) && known(m.to))
    .sort((a, b) => a.ts - b.ts);
  const houses = i.agentIds.map((agentId): PanelHouse => {
    const askedAt = i.asking.get(agentId);
    if (askedAt !== undefined) return { agentId, balloon: 'asking', since: askedAt };
    // Only the latest send counts: one that went out afterwards clears the balloon.
    const last = i.log.reduce<TeamMessage | undefined>((acc, m) => (m.from === agentId && (!acc || m.ts >= acc.ts) ? m : acc), undefined);
    if (last?.status === 'blocked' && i.now - last.ts <= PANEL_BALLOON_WINDOW_MS) return { agentId, balloon: 'blocked', since: last.ts };
    return { agentId, balloon: i.working(agentId) ? 'working' : null, since: null };
  });
  return {
    clock: { now: i.now, timeZone: PANEL_TIME_ZONE },
    pause: i.pause,
    blocked: {
      total: blocked.length,
      items: blocked.slice(-PANEL_BLOCKED_CAP).map((m) => ({ from: m.from, to: m.to, hop: m.hop, cause: blockCause(m.reason), at: m.ts })),
    },
    houses,
  };
}
