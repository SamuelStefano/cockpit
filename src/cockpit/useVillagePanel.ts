import { useCallback, useState } from 'react';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import type { VillagePanel } from '../../shared/village-panel';

export interface VillagePanelApi {
  // null until the first answer.
  villagePanel: VillagePanel | null;
  // Pull only: whoever shows the panel polls while it is visible.
  onVillagePanelGet: () => void;
}

export function useVillagePanel(send: (m: ClientMsg) => boolean): { api: VillagePanelApi; onMsg: (msg: ServerMsg) => boolean } {
  const [villagePanel, setVillagePanel] = useState<VillagePanel | null>(null);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t !== 'village-panel') return false;
    setVillagePanel(msg.panel);
    return true;
  }, []);
  const onVillagePanelGet = useCallback(() => { send({ t: 'village-panel-get' }); }, [send]);
  return { api: { villagePanel, onVillagePanelGet }, onMsg };
}
