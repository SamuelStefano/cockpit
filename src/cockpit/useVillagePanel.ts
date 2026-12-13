import { useCallback, useState } from 'react';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import { PANEL_ALERT_TEXT } from '../../shared/village-alerts';
import type { VillagePanel } from '../../shared/village-panel';
import { notifyVillageAlert } from '../lib/notify';

export interface VillagePanelApi {
  // null until the first answer.
  villagePanel: VillagePanel | null;
  // Pull only: whoever shows the panel polls while it is visible.
  onVillagePanelGet: () => void;
  onHopResend: (id: string, confirmed?: boolean) => void;
  onTaskAssign: (id: string, botId: string) => void;
}

export function useVillagePanel(send: (m: ClientMsg) => boolean): { api: VillagePanelApi; onMsg: (msg: ServerMsg) => boolean } {
  const [villagePanel, setVillagePanel] = useState<VillagePanel | null>(null);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t === 'village-alert') {
      const owner = msg.alert.owner === 'iris' ? 'Íris' : 'Ada';
      notifyVillageAlert(`${PANEL_ALERT_TEXT[msg.alert.kind]} · com ${owner}`, `cockpit-village:${msg.alert.kind}`);
      return true;
    }
    if (msg.t !== 'village-panel') return false;
    setVillagePanel(msg.panel);
    return true;
  }, []);
  const onVillagePanelGet = useCallback(() => { send({ t: 'village-panel-get' }); }, [send]);
  const onHopResend = useCallback((id: string, confirmed?: boolean) => { send({ t: 'team-message-resend', id, ...(confirmed ? { confirmed } : {}) }); }, [send]);
  const onTaskAssign = useCallback((id: string, botId: string) => { send({ t: 'planner-task-assign', id, botId }); }, [send]);
  return { api: { villagePanel, onVillagePanelGet, onHopResend, onTaskAssign }, onMsg };
}
