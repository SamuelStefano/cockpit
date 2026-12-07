import { useMemo, useState } from 'react';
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
  const markDone = (key: string) => setDone((m) => new Map(m).set(key, Date.now()));
  return { view, count, open, setOpen, markDone };
}
