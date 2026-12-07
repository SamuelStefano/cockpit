import { SessionsLoadingNote } from './sessions/SessionsLoadingNote';
import { memo } from 'react';
import { Icon, Input } from './primitives';
import { PaletteButton } from './chrome/PaletteButton';
import { AgentsSection } from './sessions/AgentsSection';
import type { Session } from '../data/types';
import type { BotView } from '../routes/equipe/team-view';
import { groupByRecency } from './sessions/group-by-recency';
import { SessionGroup } from './sessions/SessionGroup';
import { SessionRow } from './sessions/SessionRow';
import { SessionSkeletonRow } from './sessions/SessionSkeletonRow';
import { ArchivedSection } from './sessions/ArchivedSection';
import { ConfirmDelete } from './sessions/ConfirmDelete';
import { useSessionsPanel } from './sessions/useSessionsPanel';

const NO_RESULTS: Session[] = [];
const NO_AGENTS: BotView[] = [];

export interface SessionsPanelProps {
  sessions: Session[];
  loading: boolean;
  activeId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  marathon?: Set<string>;
  onToggleMarathon?: (id: string, on: boolean) => void;
  onRename: (id: string, title: string) => void;
  onDescribe?: (id: string, summary: string) => void;
  onClose: (id: string) => void;
  onDelete?: (id: string) => void;
  onStop?: (sessionKey?: string) => void;
  archived?: Session[];
  onUnhide?: (id: string) => void;
  onCloseMobile?: () => void;
  running?: Set<string>;
  stalled?: Set<string>;
  updated?: Set<string>;
  runStart?: Record<string, number>;
  userId?: string;
  agents?: BotView[];
  activeAgentId?: string | null;
  onOpenAgent?: (id: string) => void;
  onNewAgent?: () => void;
  // Backend content search: hits are merged with the local title/snippet filter.
  searchResults?: Session[];
  onSearch?: (q: string) => void;
  // Inside the shell sidebar, which already owns the title and "Nova conversa".
  embedded?: boolean;
  // Opens the command palette; the button sits beside the search field.
  onPalette?: () => void;
}

function SessionsPanelImpl({ sessions, loading, activeId, onSelect, onNew, marathon, onToggleMarathon, onRename, onDescribe, onClose, onDelete, onStop, archived = [], onUnhide, onCloseMobile, running, stalled, updated, runStart = {}, userId, agents = NO_AGENTS, activeAgentId = null, onOpenAgent, onNewAgent, searchResults = NO_RESULTS, onSearch, embedded = false, onPalette }: SessionsPanelProps) {
  const { query, setQuery, searchRef, archive, deleteId, setDeleteId, pinned, togglePin, dismissedWaiting, dismissWaiting, filtered } = useSessionsPanel({ sessions, archived, searchResults, onSearch, userId, activeId, onClose, onUnhide, onSelect });

  const renderRow = (s: Session) => (
    <SessionRow key={s.id} s={s} active={s.id === activeId}
      waitingDismissed={dismissedWaiting.has(s.id)} onDismissWaiting={dismissWaiting}
      running={running?.has(s.id)} stalled={stalled?.has(s.id)} updated={updated?.has(s.id)} runStart={runStart[s.id]} pinned={pinned.has(s.id)} onTogglePin={togglePin}
      marathon={marathon?.has(s.id)} onToggleMarathon={onToggleMarathon}
      onSelect={(id) => { onSelect(id); onCloseMobile && onCloseMobile(); }}
      onRename={onRename} onDescribe={onDescribe} onClose={archive} onDelete={onDelete ? setDeleteId : undefined} onStop={onStop} />
  );

  return (
    <div className="flex h-full flex-col bg-neutral-950">
      {!embedded && (
        <div className="shrink-0 space-y-2 px-2.5 pt-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-500">Conversas</span>
            {onCloseMobile && (
              <button onClick={onCloseMobile} title="Fechar painel de sessões" aria-label="Fechar painel de sessões" className="flex items-center justify-center rounded-md p-1 text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200 lg:hidden pointer-coarse:h-11 pointer-coarse:w-11">
                <Icon name="x" size={16} />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex shrink-0 items-center gap-1 px-2 pt-1.5">
        <div className="min-w-0 flex-1">
          <Input
            ref={searchRef} size="sm" icon="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar conversas" aria-label="Buscar conversas" type="search"
          />
        </div>
        {onPalette && <PaletteButton size="sm" onClick={onPalette} />}
      </div>

      <div className="scroll-thin mt-1.5 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 pb-3">
        {!query.trim() && onOpenAgent && (
          <AgentsSection compact={!!onCloseMobile} views={agents} activeId={activeAgentId} onNew={onNewAgent && (() => { onNewAgent(); onCloseMobile?.(); })} onOpen={(id) => { onOpenAgent(id); onCloseMobile?.(); }} />
        )}
        {loading && sessions.length === 0 ? (
          <div className="space-y-1.5" role="status" aria-label="Carregando sessões">
            <SessionsLoadingNote />
            {Array.from({ length: 4 }).map((_, i) => <SessionSkeletonRow key={i} />)}
          </div>
        ) : filtered.length === 0 ? null : (
          groupByRecency(filtered, { now: Date.now(), pinned, running, dismissed: dismissedWaiting }).map((g) => (
            <SessionGroup key={g.label} label={g.label}>
              {g.items.map((s) => renderRow(s))}
            </SessionGroup>
          ))
        )}
        {!loading && onUnhide && <ArchivedSection archived={archived} onUnhide={onUnhide} onDelete={onDelete ? setDeleteId : undefined} onView={(id) => { onSelect(id); onCloseMobile && onCloseMobile(); }} />}
      </div>
      {deleteId && onDelete && (
        <ConfirmDelete
          title={(sessions.find((s) => s.id === deleteId) || archived.find((s) => s.id === deleteId))?.title || 'esta sessão'}
          onConfirm={() => { onDelete(deleteId); setDeleteId(null); }}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  );
}

// Memoized: App re-renders on every streamed delta, keystroke and 2 s stats frame,
// and none of those touch the sidebar's props (useCockpit.sidebar-stable.test.ts
// pins that). Re-rendering hundreds of rows each time cost ~8 ms per frame.
export const SessionsPanel = memo(SessionsPanelImpl);
