import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { TeamBot } from '../../../../shared/protocol';
import { botName, type TeamMessage } from '../../../../shared/team-messages';
import type { TeamMessagesQuery } from '../../../cockpit/useTeam';
import { FEED_LIMIT, feedBots, filterFeed, groupThreads } from './thread-feed';

interface ThreadFeedInput {
  messages: TeamMessage[];
  bots: TeamBot[];
  connected: boolean;
  onGet: (q?: TeamMessagesQuery) => void;
}

export function useThreadFeed({ messages, bots, connected, onGet }: ThreadFeedInput) {
  const [botId, setBotId] = useState('');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const onToggle = useCallback((id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const byId = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  useEffect(() => { if (connected) onGet({ limit: FEED_LIMIT }); }, [connected, onGet]);
  const nameOf = useCallback((id: string) => botName(bots, id), [bots]);
  const botIds = useMemo(() => feedBots(messages).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'pt-BR')), [messages, nameOf]);
  const threads = useMemo(() => groupThreads(filterFeed(messages, { botId: botId || undefined, query: deferredQuery }, nameOf)), [messages, botId, deferredQuery, nameOf]);
  return { threads, botIds, botId, setBotId, query, setQuery, nameOf, byId, expanded, onToggle, total: messages.length };
}
