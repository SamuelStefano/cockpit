import type { TeamWallEvent, TeamWallEventKind } from '../shared/team-wall';

export const WALL_EVENT_CAP = 100;
export const WALL_EVENT_TTL_MS = 60_000;

let ring: TeamWallEvent[] = [];
let lastSeq = 0;

export function recordWallEvent(agentId: string, kind: TeamWallEventKind, now = Date.now()): void {
  // Seeded by the clock so a restarted server never reuses a number a tab has seen.
  lastSeq = Math.max(lastSeq + 1, now);
  ring = [...ring.slice(1 - WALL_EVENT_CAP), { seq: lastSeq, agentId, kind, at: now }];
}

export function wallEvents(now = Date.now()): TeamWallEvent[] {
  return ring.filter((e) => now - e.at <= WALL_EVENT_TTL_MS);
}

// Changes with every recorded event: a cached wall keyed by it never hides a fresh one.
export function wallEventSeq(): number {
  return lastSeq;
}

export function _resetWallEvents(): void {
  ring = [];
  lastSeq = 0;
}
