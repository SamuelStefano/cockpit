import { useEffect, useRef } from 'react';
import type { TeamWall } from '../../../../shared/team-wall';
import { cuesToPlay, diffBySeq } from './agent-cues';
import { playAgentCue } from './village-audio';

// Every polling stretch starts over: the answer already held is stale and the
// first new one is a silent baseline, so nothing missed meanwhile plays late.
export function useWallCues(live: boolean, wall: TeamWall | null | undefined): void {
  const seen = useRef<number | null>(null);
  const stale = useRef(wall);
  useEffect(() => {
    if (!live) { seen.current = null; stale.current = wall; return; }
    if (!wall || wall === stale.current) return;
    const diff = diffBySeq(seen.current, wall.events);
    seen.current = diff.seen;
    for (const kind of cuesToPlay(diff.fresh)) playAgentCue(kind);
  }, [live, wall]);
}
