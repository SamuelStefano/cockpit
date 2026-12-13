import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMsg, DeployWait, ServerMsg } from '../../shared/protocol';

export function useDeployWait(send: (m: ClientMsg) => boolean, box: string | null, connected: boolean) {
  const [deployWait, setDeployWait] = useState<DeployWait | null>(null);
  // The relay's screen role comes from the account, but each box's agent authorizes on its own.
  const refused = useRef(false);
  useEffect(() => { refused.current = false; }, [box, connected]);
  useEffect(() => { setDeployWait(null); }, [box]);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t === 'error' && msg.denied === 'deploy-wait-get') {
      refused.current = true;
      setDeployWait(null);
      return true;
    }
    if (msg.t !== 'deploy-wait') return false;
    setDeployWait(msg.wait);
    return true;
  }, []);
  const onDeployWaitGet = useCallback(() => { if (!refused.current) send({ t: 'deploy-wait-get' }); }, [send]);
  return { deployWait, onDeployWaitGet, onMsg };
}
