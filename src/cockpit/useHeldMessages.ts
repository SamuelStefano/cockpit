import { useCallback, useEffect, useState } from 'react';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import type { HeldTeamMessage } from '../../shared/team-messages';

export interface HeldApi {
  items: HeldTeamMessage[];
  error?: string;
  onDeliver: (id: string, confirmed?: boolean) => void;
  onDiscard: (id: string) => void;
}

export function useHeldMessages(send: (m: ClientMsg) => boolean) {
  const [items, setItems] = useState<HeldTeamMessage[]>([]);
  const [error, setError] = useState<string>();
  const [allowed, setAllowed] = useState(false);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t !== 'team-held') return false;
    setItems(msg.items);
    setError(msg.error);
    return true;
  }, []);
  const api: HeldApi = {
    items: allowed ? items : [],
    error,
    onDeliver: useCallback((id: string, confirmed?: boolean) => { send({ t: 'team-held-deliver', id, ...(confirmed ? { confirmed } : {}) }); }, [send]),
    onDiscard: useCallback((id: string) => { send({ t: 'team-held-discard', id }); }, [send]),
  };
  const sync = useCallback((isOwner: boolean, connected: boolean) => {
    setAllowed(isOwner);
    if (isOwner && connected) send({ t: 'team-held-get' });
  }, [send]);
  return { api, onMsg, sync };
}
