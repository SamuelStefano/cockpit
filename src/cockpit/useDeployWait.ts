import { useCallback, useState } from 'react';
import type { ClientMsg, DeployWait, ServerMsg } from '../../shared/protocol';

export function useDeployWait(send: (m: ClientMsg) => boolean) {
  const [deployWait, setDeployWait] = useState<DeployWait | null>(null);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t !== 'deploy-wait') return false;
    setDeployWait(msg.wait);
    return true;
  }, []);
  const onDeployWaitGet = useCallback(() => { send({ t: 'deploy-wait-get' }); }, [send]);
  return { deployWait, onDeployWaitGet, onMsg };
}
