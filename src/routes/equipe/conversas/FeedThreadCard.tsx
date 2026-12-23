import type { TeamBot } from '../../../../shared/protocol';
import type { FeedThread } from './thread-feed';
import { brtDay, dayLabel } from './thread-feed';
import { FeedLine } from './FeedLine';

interface FeedThreadCardProps {
  thread: FeedThread;
  byId: Map<string, TeamBot>;
  nameOf: (id: string) => string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
}

export function FeedThreadCard({ thread, byId, nameOf, expanded, onToggle }: FeedThreadCardProps) {
  const [a, b] = thread.pair;
  const first = thread.items[0];
  return (
    <article data-thread={thread.key} className="min-w-0 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/70">
      <header className="flex min-w-0 items-center gap-2 border-b border-neutral-800/80 px-3 py-2 text-[13px]">
        <span className="min-w-0 truncate font-semibold text-neutral-100">{nameOf(a)} · {nameOf(b)}</span>
        <span className="ml-auto shrink-0 text-[12px] tabular-nums text-neutral-500">{dayLabel(first.ts)} · {thread.items.length} {thread.items.length === 1 ? 'mensagem' : 'mensagens'}</span>
      </header>
      <ul className="divide-y divide-neutral-900">
        {thread.items.map((m, i) => {
          const prev = thread.items[i - 1];
          const showDay = !!prev && brtDay(m.ts) !== brtDay(prev.ts);
          return (
            <FeedLine key={m.id} m={m} byId={byId} nameOf={nameOf} expanded={expanded.has(m.id)} onToggle={onToggle}
              showDay={showDay} sameSender={!showDay && prev?.from === m.from} />
          );
        })}
      </ul>
    </article>
  );
}
