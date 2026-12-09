import { Button, EmptyState } from '../../components/primitives';
import type { RondaView } from './world/ronda-view';
import type { SinceSummary } from './world/since-last-seen';
import { RondaRowCard, type RondaActions } from './RondaRowCard';

interface RondaPanelProps {
  view: RondaView;
  count: number | null;
  actions: RondaActions;
  onDone: (key: string) => void;
  onClose: () => void;
  summary?: SinceSummary | null;
  onDismissSummary?: () => void;
}

export function RondaPanel({ view, count, actions, onDone, onClose, summary = null, onDismissSummary }: RondaPanelProps) {
  return (
    <section role="dialog" aria-label="Precisa de você" className="absolute inset-x-2 top-24 z-20 mx-auto flex max-h-[calc(100%-7rem)] max-w-md flex-col rounded-xl border border-white/10 bg-neutral-950/95 p-3 text-xs text-neutral-200 shadow-xl sm:left-auto sm:right-2 sm:top-12 sm:mx-0 sm:w-96">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Precisa de você{count !== null ? ` (${count})` : ''}</h2>
        <Button variant="ghost" size="xs" icon="x" aria-label="Fechar a ronda" onClick={onClose} />
      </div>
      {summary && (
        <div role="region" aria-label="Enquanto você dormia" className="mb-2 rounded-lg border border-white/10 bg-white/5 p-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Enquanto você dormia</h3>
            <Button variant="ghost" size="xs" icon="x" aria-label="Dispensar resumo" onClick={onDismissSummary} />
          </div>
          <p className="mt-1 text-neutral-300">{summary.lines[0]}</p>
          <ul className="mt-1 space-y-0.5 text-neutral-400">{summary.lines.slice(1).map((l) => <li key={l}>{l}</li>)}</ul>
        </div>
      )}
      {view.status === 'loading' && <p role="status" className="py-4 text-center text-neutral-400">Carregando a ronda...</p>}
      {view.status === 'offline' && <p role="alert" className="py-4 text-center text-amber-300">Sem sinal do servidor: não dá para saber o que está parado agora.</p>}
      {view.status === 'live' && view.rows.length === 0 && <EmptyState size="sm" icon="check" title="Nada parado" description="Nenhum bot esperando você agora." />}
      {view.status === 'live' && view.rows.length > 0 && (
        <ul className="scroll-thin min-h-0 space-y-1.5 overflow-y-auto">
          {view.rows.map((r) => <RondaRowCard key={r.item.key} row={r} actions={actions} onDone={() => onDone(r.item.key)} />)}
        </ul>
      )}
    </section>
  );
}
