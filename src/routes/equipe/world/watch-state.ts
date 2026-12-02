import { WATCH_MAX_ITEMS, type WatchChunk, type WatchItem, type WatchState as ServerWatchState } from '../../../../shared/team-watch';

export interface WatchView {
  botId: string | null;
  status: 'idle' | 'loading' | ServerWatchState;
  items: WatchItem[];
  message: string | null;
}

export type WatchAction =
  | { t: 'open'; botId: string }
  | { t: 'close' }
  | { t: 'snapshot'; botId: string; state: ServerWatchState; items: WatchItem[]; message?: string }
  | { t: 'chunk'; botId: string; chunk: WatchChunk };

export const initialWatch: WatchView = { botId: null, status: 'idle', items: [], message: null };

const cap = (items: WatchItem[]): WatchItem[] => (items.length > WATCH_MAX_ITEMS ? items.slice(-WATCH_MAX_ITEMS) : items);

// A streamed delta/thinking extends the trailing live item of its kind; anything else starts a new one.
function append(items: WatchItem[], kind: 'message' | 'thinking', text: string): WatchItem[] {
  const last = items.at(-1);
  if (last && last.kind === kind && last.id.startsWith('live-') && (kind === 'thinking' || (last.kind === 'message' && last.role === 'assistant'))) {
    return [...items.slice(0, -1), { ...last, text: last.text + text } as WatchItem];
  }
  const id = `live-${items.length}-${kind}`;
  return cap([...items, kind === 'thinking' ? { kind, id, text } : { kind, id, role: 'assistant', text }]);
}

export function watchReducer(s: WatchView, a: WatchAction): WatchView {
  switch (a.t) {
    case 'open': return { ...initialWatch, botId: a.botId, status: 'loading' };
    case 'close': return initialWatch;
    case 'snapshot': return s.botId === a.botId ? { ...s, status: a.state, items: a.items, message: a.message ?? null } : s;
    case 'chunk': {
      if (s.botId !== a.botId || s.status === 'loading') return s;
      const c = a.chunk;
      if (c.kind === 'delta') return { ...s, items: append(s.items, 'message', c.text) };
      if (c.kind === 'thinking') return { ...s, items: append(s.items, 'thinking', c.text) };
      if (c.kind === 'command') {
        const i = s.items.findIndex((x) => x.kind === 'command' && x.id === c.item.id);
        return { ...s, items: i < 0 ? cap([...s.items, c.item]) : s.items.map((x, j) => (j === i ? c.item : x)) };
      }
      if (c.kind === 'error') return { ...s, message: c.message };
      return s;
    }
  }
}
