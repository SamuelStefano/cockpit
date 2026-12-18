import { EmptyState, Input } from '../../../components/primitives';
import type { TeamBot } from '../../../../shared/protocol';
import type { TeamMessage } from '../../../../shared/team-messages';
import type { TeamMessagesQuery } from '../../../cockpit/useTeam';
import { useThreadFeed } from './useThreadFeed';
import { useScrollAnchor } from './useScrollAnchor';
import { FeedThreadCard } from './FeedThreadCard';

interface ConversasProps {
  messages: TeamMessage[];
  bots: TeamBot[];
  connected: boolean;
  onGet: (q?: TeamMessagesQuery) => void;
}

export function Conversas({ messages, bots, connected, onGet }: ConversasProps) {
  const f = useThreadFeed({ messages, bots, connected, onGet });
  const scroll = useScrollAnchor<HTMLDivElement>(f.threads);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-900 px-4 py-3 md:px-8">
        <div className="min-w-0 flex-1 basis-48">
          <Input icon="search" type="search" value={f.query} onChange={(e) => f.setQuery(e.target.value)} placeholder="Buscar nas conversas" aria-label="Buscar nas conversas" className="pointer-coarse:min-h-11" />
        </div>
        <select value={f.botId} onChange={(e) => f.setBotId(e.target.value)} aria-label="Filtrar por agente"
          className="min-w-0 max-w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-[13px] text-neutral-200 outline-hidden focus:border-orange-500/40 pointer-coarse:min-h-11">
          <option value="">Todos os agentes</option>
          {f.botIds.map((id) => <option key={id} value={id}>{f.nameOf(id)}</option>)}
        </select>
        <span role="status" className="flex items-center gap-1.5 text-[12px] text-neutral-400">
          <span className={`inline-block h-2 w-2 rounded-full ${connected ? 'animate-pulse bg-green-400' : 'bg-neutral-600'}`} />
          {connected ? 'ao vivo' : 'sem conexão'}
        </span>
      </div>
      <div ref={scroll.ref} onScroll={scroll.onScroll} className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto flex w-full max-w-[960px] flex-col gap-3 p-4 md:p-8">
          {f.threads.length === 0 ? (
            <EmptyState size="sm" icon="message" title={f.total ? 'Nada encontrado' : 'Nenhuma conversa ainda'}
              description={f.total ? 'Mude a busca ou o agente.' : 'Quando um agente falar com outro, aparece aqui.'} />
          ) : f.threads.map((t) => (
            <FeedThreadCard key={t.key} thread={t} byId={f.byId} nameOf={f.nameOf} expanded={f.expanded} onToggle={f.onToggle} />
          ))}
        </div>
      </div>
    </div>
  );
}
