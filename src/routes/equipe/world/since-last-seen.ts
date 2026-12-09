import type { PanelFeed } from './world-panel';

export const LAST_SEEN_KEY = 'deck.vila.lastSeen';
const MAX_LINES = 4;

export interface SeenItem { key: string; title: string }
export interface SeenBot { id: string; name: string }
export interface SeenSnapshot { at: number; items: SeenItem[]; working: SeenBot[] }
export interface SinceSummary { resolved: number; added: number; finished: number; lines: string[] }

export function snapshotOf(feed: PanelFeed, rows: readonly { item: { key: string }; title: string }[], nameOf: (id: string) => string): SeenSnapshot | null {
  if (feed.status !== 'live') return null;
  const items = rows.map((r) => ({ key: r.item.key, title: r.title }));
  const working = feed.panel.houses.filter((h) => h.running).map((h) => ({ id: h.agentId, name: nameOf(h.agentId) }));
  return { at: feed.panel.clock.now, items, working };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function sinceLastSeen(current: SeenSnapshot | null, last: SeenSnapshot | null): SinceSummary | null {
  if (!current || !last) return null;
  const nowKeys = new Set(current.items.map((i) => i.key));
  const prevKeys = new Set(last.items.map((i) => i.key));
  const resolved = last.items.filter((i) => !nowKeys.has(i.key));
  const added = current.items.filter((i) => !prevKeys.has(i.key));
  const stillRunning = new Set(current.working.map((b) => b.id));
  const finished = last.working.filter((b) => !stillRunning.has(b.id));
  if (!resolved.length && !added.length && !finished.length) return null;
  const lines = [
    ...resolved.map((i) => `Resolvido: ${i.title}`),
    ...added.map((i) => `Novo: ${i.title}`),
    ...finished.map((b) => `${b.name} terminou`),
  ];
  const head = [
    resolved.length ? plural(resolved.length, 'resolvido', 'resolvidos') : '',
    added.length ? plural(added.length, 'novo', 'novos') : '',
    finished.length ? plural(finished.length, 'bot terminou', 'bots terminaram') : '',
  ].filter(Boolean);
  return { resolved: resolved.length, added: added.length, finished: finished.length, lines: [head.join(' · '), ...lines.slice(0, MAX_LINES)] };
}

export function loadLastSeen(storage: Pick<Storage, 'getItem'> = localStorage): SeenSnapshot | null {
  try {
    const v = JSON.parse(storage.getItem(LAST_SEEN_KEY) ?? 'null');
    if (v && typeof v.at === 'number' && Array.isArray(v.items) && Array.isArray(v.working)) return v as SeenSnapshot;
  } catch { /* corrupt entry counts as first visit */ }
  return null;
}

export function saveLastSeen(s: SeenSnapshot, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try { storage.setItem(LAST_SEEN_KEY, JSON.stringify(s)); } catch { /* quota or private mode */ }
}
