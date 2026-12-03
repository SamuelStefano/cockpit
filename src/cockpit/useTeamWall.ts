import { useCallback, useState } from 'react';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import type { TeamWall } from '../../shared/team-wall';

export interface TeamWallApi {
  // null until the first answer.
  teamWall: TeamWall | null;
  // Pull only: whoever shows the wall polls while it is visible.
  onTeamWallGet: () => void;
}

export function useTeamWall(send: (m: ClientMsg) => boolean): { api: TeamWallApi; onMsg: (msg: ServerMsg) => boolean } {
  const [teamWall, setTeamWall] = useState<TeamWall | null>(null);
  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t !== 'team-wall') return false;
    setTeamWall(msg.wall);
    return true;
  }, []);
  const onTeamWallGet = useCallback(() => { send({ t: 'team-wall-get' }); }, [send]);
  return { api: { teamWall, onTeamWallGet }, onMsg };
}
