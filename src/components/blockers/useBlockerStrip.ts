import { useEffect, useMemo, useState } from 'react';
import type { Blocker } from '../../../shared/blockers';
import type { HeldTeamMessage } from '../../../shared/team-messages';
import { onBlockersOpen } from '../../lib/blocker-open';
import { relAge } from '../../lib/time';

export function useBlockerStrip(items: Blocker[], held: HeldTeamMessage[]) {
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => onBlockersOpen(() => setExpanded(true)), []);
  useEffect(() => {
    setNow(Date.now());
    if (!items.length && !held.length) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [items, held]);
  const sorted = useMemo(() => [...items].sort((a, b) => b.at - a.at), [items]);
  const since = (at: number) => {
    const age = relAge(at, now);
    return age === 'agora' ? age : `há ${age}`;
  };
  return { sorted, expanded, toggle: () => setExpanded((v) => !v), since };
}
