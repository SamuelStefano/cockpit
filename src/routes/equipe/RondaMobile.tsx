import { useEffect, useRef } from 'react';
import { EmptyState } from '../../components/primitives';
import type { RondaView } from './world/ronda-view';
import type { SinceSummary } from './world/since-last-seen';
import { RondaSummary } from './RondaSummary';
import { RondaRowCard, type RondaActions } from './RondaRowCard';

interface RondaMobileProps {
  view: RondaView;
  count: number | null;
  actions: RondaActions;
  onDone: (key: string) => void;
  focusKey?: string | null;
  summary?: SinceSummary | null;
  onDismissSummary?: () => void;
}

export function RondaMobile({ view, count, actions, onDone, focusKey = null, summary = null, onDismissSummary }: RondaMobileProps) {
  const list = useRef<HTMLUListElement>(null);
  const rows = view.status === 'live' ? view.rows : [];
  const present = !!focusKey && rows.some((r) => r.item.key === focusKey);
  useEffect(() => {
    if (!present) return;
    const el = [...(list.current?.querySelectorAll<HTMLElement>('[data-ronda-key]') ?? [])].find((n) => n.dataset.rondaKey === focusKey);
    el?.scrollIntoView?.({ block: 'center' });
  }, [present, focusKey]);
  return (
    <section aria-label="Precisa de você" className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl border border-white/10 bg-[#0a0908] p-3 text-sm text-neutral-200" data-ronda-mobile="1">
      <h2 className="text-base font-semibold">Precisa de você{count !== null ? ` (${count})` : ''}</h2>
      {summary && <RondaSummary summary={summary} onDismiss={onDismissSummary} />}
      {view.status === 'loading' && <p role="status" className="py-4 text-center text-neutral-400">Carregando a ronda...</p>}
      {view.status === 'offline' && <p role="alert" className="py-4 text-center text-amber-300">Sem sinal do servidor: não dá para saber o que está parado agora.</p>}
      {view.status === 'live' && rows.length === 0 && <EmptyState size="sm" icon="check" title="Nada parado" description="Nenhum bot esperando você agora." />}
      {rows.length > 0 && (
        <ul ref={list} className="scroll-thin min-h-0 space-y-2 overflow-y-auto">
          {rows.map((r) => <RondaRowCard key={r.item.key} row={r} actions={actions} highlighted={r.item.key === focusKey} onDone={() => onDone(r.item.key)} />)}
        </ul>
      )}
    </section>
  );
}
