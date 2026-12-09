import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadLastSeen, saveLastSeen, sinceLastSeen, snapshotOf, type SeenSnapshot } from './since-last-seen';
import { rondaView, type RondaView } from './ronda-view';
import type { PanelFeed } from './world-panel';

export const RONDA_HIDE_MS = 20_000;

export function useRonda(feed: PanelFeed, nameOf: (id: string) => string, taskTitle: (id: string) => string | undefined) {
  const [open, setOpen] = useState(true);
  const [done, setDone] = useState<ReadonlyMap<string, number>>(() => new Map());
  const view = useMemo((): RondaView => {
    const v = rondaView(feed, nameOf, taskTitle);
    if (v.status !== 'live') return v;
    const now = feed.status === 'live' ? feed.now : Date.now();
    return { status: 'live', rows: v.rows.filter((r) => now - (done.get(r.item.key) ?? -Infinity) > RONDA_HIDE_MS) };
  }, [feed, nameOf, taskTitle, done]);
  const count = view.status === 'live' ? view.rows.length : null;
  const [lastSeen] = useState(() => loadLastSeen());
  const [dismissed, setDismissed] = useState(false);
  const current = useMemo(() => (view.status === 'live' ? snapshotOf(feed, view.rows, nameOf) : null), [feed, view, nameOf]);
  const latest = useRef<SeenSnapshot | null>(null);
  latest.current = current;
  const summary = useMemo(() => (dismissed ? null : sinceLastSeen(current, lastSeen)), [dismissed, current, lastSeen]);
  const commitSeen = useCallback(() => { if (latest.current) saveLastSeen(latest.current); }, []);
  useEffect(() => commitSeen, [commitSeen]);
  const close = useCallback(() => { commitSeen(); setOpen(false); }, [commitSeen]);
  const dismiss = useCallback(() => { commitSeen(); setDismissed(true); }, [commitSeen]);
  const markDone = (key: string) => setDone((m) => new Map(m).set(key, Date.now()));
  return { view, count, open, setOpen, close, markDone, summary, dismiss };
}
