import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadLastSeen, saveLastSeen, sinceLastSeen, snapshotOf, visitBaseline, type SeenSnapshot } from './since-last-seen';
import { rondaView, type RondaView } from './ronda-view';
import type { PanelFeed } from './world-panel';

export const RONDA_HIDE_MS = 20_000;

export function useRonda(feed: PanelFeed, nameOf: (id: string) => string, taskTitle: (id: string) => string | undefined, userId?: string) {
  const [open, setOpen] = useState(true);
  const [done, setDone] = useState<ReadonlyMap<string, number>>(() => new Map());
  const source = useMemo(() => rondaView(feed, nameOf, taskTitle), [feed, nameOf, taskTitle]);
  const view = useMemo((): RondaView => {
    const v = source;
    if (v.status !== 'live') return v;
    const now = feed.status === 'live' ? feed.now : Date.now();
    return { status: 'live', rows: v.rows.filter((r) => now - (done.get(r.item.key) ?? -Infinity) > RONDA_HIDE_MS) };
  }, [feed, source, done]);
  const count = view.status === 'live' ? view.rows.length : null;
  const [baseline, setBaseline] = useState(() => visitBaseline(loadLastSeen(userId), Date.now()));
  // Snapshot the source rows: items only hidden by "done" are still there, not resolved.
  const current = useMemo(() => (source.status === 'live' ? snapshotOf(feed, source.rows, nameOf) : null), [feed, source, nameOf]);
  const latest = useRef<SeenSnapshot | null>(null);
  if (current) latest.current = current;
  const pending = useRef(baseline);
  const summary = useMemo(() => sinceLastSeen(current, baseline), [current, baseline]);
  const commitSeen = useCallback(() => {
    const seen = latest.current;
    if (!seen) return;
    const keep = sinceLastSeen(seen, pending.current) ? pending.current ?? undefined : undefined;
    saveLastSeen({ ...seen, at: Date.now(), baseline: keep }, userId);
  }, [userId]);
  useEffect(() => {
    window.addEventListener('pagehide', commitSeen);
    return () => { window.removeEventListener('pagehide', commitSeen); commitSeen(); };
  }, [commitSeen]);
  const close = useCallback(() => { commitSeen(); setOpen(false); }, [commitSeen]);
  const dismiss = useCallback(() => { pending.current = null; setBaseline(null); commitSeen(); }, [commitSeen]);
  const markDone = (key: string) => setDone((m) => new Map(m).set(key, Date.now()));
  return { view, count, open, setOpen, close, markDone, summary, dismiss };
}
