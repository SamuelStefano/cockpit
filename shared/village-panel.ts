// The village company panel, readable by every role. Ids, numbers and closed enums
// only: no message text, block reason or question ever enters this payload.
import type { PlannerTask } from './planner';
import { VILLAGE_SENDER, type TeamMessage } from './team-messages';
import { isResendable, resendIdOf } from './ronda';

export const PANEL_TIME_ZONE = 'America/Sao_Paulo';
export const PANEL_BLOCKED_WINDOW_MS = 24 * 60 * 60 * 1000;
export const PANEL_BALLOON_WINDOW_MS = 60 * 60 * 1000;
export const PANEL_BLOCKED_CAP = 20;

export type PanelBlockCause = 'paused' | 'hops' | 'budget' | 'other';
export type PanelBalloon = 'asking' | 'blocked' | 'working';
// The role of whoever flipped the switch; null when the file predates the field.
export type PanelPauser = 'admin' | 'student';

export interface PanelPause { paused: boolean; since: number | null; by: PanelPauser | null }
export interface PanelBlockedHop { id: string; from: string; to: string; hop: number; cause: PanelBlockCause; at: number; resendable: boolean; masked?: boolean }
// `running` is the live fact; the balloon is only what the house shows on top.
export interface PanelHouse { agentId: string; running: boolean; balloon: PanelBalloon | null; since: number | null; queued?: number }
// Neither done nor backlog; `unowned` (no bot and no sector) is part of `total`.
export interface PanelUnownedTask { id: string; since: number }
export interface PanelOpenTasks { total: number; unowned: number; unownedItems: PanelUnownedTask[] }

export type PanelAlertKind = 'clock-stopped' | 'paused' | 'hop-held';
export type PanelAlertOwner = 'iris' | 'ada';
export interface PanelAlert { kind: PanelAlertKind; owner: PanelAlertOwner; since: number }

export interface VillagePanel {
  clock: { now: number; timeZone: string };
  pause: PanelPause;
  // `total` counts the whole window; `items` keeps the newest ones, oldest first.
  blocked: { total: number; items: PanelBlockedHop[] };
  houses: PanelHouse[];
  openTasks: PanelOpenTasks;
  // The red states open right now, as the server's watcher recorded them.
  alerts: PanelAlert[];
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
  // Agent id -> parked messages its open question is holding back.
  queued?: ReadonlyMap<string, number>;
  working: (agentId: string) => boolean;
  tasks: readonly Pick<PlannerTask, 'id' | 'createdAt' | 'column' | 'ownerBotId' | 'ownerSector'>[];
  alerts: readonly PanelAlert[];
  now: number;
}

export function buildVillagePanel(i: VillagePanelInput): VillagePanel {
  const ids = new Set(i.agentIds);
  const known = (id: string) => ids.has(id) || id === VILLAGE_SENDER;
  const logged = new Set(i.log.map((m) => m.id));
  const blocked = i.log
    .filter((m) => m.status === 'blocked' && i.now - m.ts <= PANEL_BLOCKED_WINDOW_MS && known(m.from) && known(m.to) && !logged.has(resendIdOf(m.id)))
    .sort((a, b) => a.ts - b.ts);
  // Only the latest send counts: one that went out afterwards clears the balloon.
  const lastSent = new Map<string, TeamMessage>();
  for (const m of i.log) {
    const prev = lastSent.get(m.from);
    if (!prev || m.ts >= prev.ts) lastSent.set(m.from, m);
  }
  const houses = i.agentIds.map((agentId): PanelHouse => {
    const running = i.working(agentId);
    const house = (balloon: PanelBalloon | null, since: number | null): PanelHouse => ({ agentId, running, balloon, since });
    const askedAt = i.asking.get(agentId);
    if (askedAt !== undefined) {
      const queued = i.queued?.get(agentId);
      return { ...house('asking', askedAt), ...(queued ? { queued } : {}) };
    }
    const last = lastSent.get(agentId);
    if (last?.status === 'blocked' && i.now - last.ts <= PANEL_BALLOON_WINDOW_MS) return house('blocked', last.ts);
    return house(running ? 'working' : null, null);
  });
  const open = i.tasks.filter((t) => t.column !== 'done' && t.column !== 'backlog');
  const unowned = open.filter((t) => !t.ownerBotId && !t.ownerSector).sort((a, b) => a.createdAt - b.createdAt);
  return {
    clock: { now: i.now, timeZone: PANEL_TIME_ZONE },
    pause: i.pause,
    blocked: {
      total: blocked.length,
      items: blocked.slice(-PANEL_BLOCKED_CAP).map((m) => ({ id: m.id, from: m.from, to: m.to, hop: m.hop, cause: blockCause(m.reason), at: m.ts, resendable: isResendable(m) })),
    },
    houses,
    openTasks: { total: open.length, unowned: unowned.length, unownedItems: unowned.slice(0, PANEL_BLOCKED_CAP).map((t) => ({ id: t.id, since: t.createdAt })) },
    alerts: [...i.alerts],
  };
}
