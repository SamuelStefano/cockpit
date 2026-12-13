import { useCallback, useState } from 'react';
import type { ClientMsg, IncidentSummary, ServerMsg } from '../../shared/protocol';

export function useIncidents(send: (m: ClientMsg) => boolean) {
  const [incidents, setIncidents] = useState<IncidentSummary | null>(null);
  const onIncidentsGet = useCallback(() => { send({ t: 'incidents-get' }); }, [send]);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t !== 'incidents') return false;
    setIncidents(msg.summary);
    return true;
  }, []);
  return { incidents, onIncidentsGet, onMsg };
}
