import { TEAM_WALL_EVENT_KINDS, type TeamWallEvent, type TeamWallEventKind } from '../../../../shared/team-wall';

export type AgentCue = TeamWallEventKind;
export type SeqEvent = Pick<TeamWallEvent, 'seq' | 'kind'>;
export interface SeqDiff<T> { seen: number; fresh: T[] }

// `seen` is null before the first answer, which only sets the baseline.
export function diffBySeq<T extends { seq: number }>(seen: number | null, events: readonly T[]): SeqDiff<T> {
  const top = events.reduce((m, e) => Math.max(m, e.seq), seen ?? 0);
  if (seen === null) return { seen: top, fresh: [] };
  return { seen: top, fresh: events.filter((e) => e.seq > seen).sort((a, b) => a.seq - b.seq) };
}

// A burst in one poll plays each kind once instead of stacking.
export const cuesToPlay = (fresh: readonly SeqEvent[]): AgentCue[] => TEAM_WALL_EVENT_KINDS.filter((k) => fresh.some((e) => e.kind === k));
