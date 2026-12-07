import { useCallback, useMemo, useState } from 'react';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import type { VillagePlanView, VillageView } from '../../shared/village';

export interface VillageRoundApi {
  view: VillageView | null;
  plan: VillagePlanView | null;
  onGet: () => void;
  onDry: () => void;
  onConfig: (patch: { enabled?: boolean; dailyCap?: number }) => void;
}

export function useVillageRound(send: (m: ClientMsg) => boolean): { api: { villageRound: VillageRoundApi }; onMsg: (msg: ServerMsg) => boolean } {
  const [view, setView] = useState<VillageView | null>(null);
  const [plan, setPlan] = useState<VillagePlanView | null>(null);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t === 'village') { setView(msg.village); return true; }
    if (msg.t === 'village-plan') { setPlan(msg.plan); return true; }
    return false;
  }, []);
  const onGet = useCallback(() => { send({ t: 'village-get' }); }, [send]);
  const onDry = useCallback(() => { setPlan(null); send({ t: 'village-dry' }); }, [send]);
  const onConfig = useCallback((patch: { enabled?: boolean; dailyCap?: number }) => { send({ t: 'village-config', ...patch }); }, [send]);
  const villageRound = useMemo(() => ({ view, plan, onGet, onDry, onConfig }), [view, plan, onGet, onDry, onConfig]);
  return { api: { villageRound }, onMsg };
}
