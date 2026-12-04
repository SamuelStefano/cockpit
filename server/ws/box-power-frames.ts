import type { WebSocket } from 'ws';
import type { ClientMsg } from '../../shared/protocol';
import { livePcHeavy, powerReport, reportPower, setBoxPower, type BoxPowerDeps } from '../box-power';
import { inFlight } from '../deck-ops';
import { powerInfo, turnDeckOff } from '../deck-power';
import { executorConfigured } from '../heavy-executor';
import { setHeavyPaused } from '../heavy-jobs';
import { readHeavyPause } from '../heavy-switch';
import { liveHeavyDeps } from './heavy-frames';
import { busyFrame } from './threads';
import { send } from './broadcast';

export function liveBoxPowerDeps(): BoxPowerDeps {
  return {
    info: () => powerInfo(),
    // pgrep does not exist on Windows: this process's own turns count too.
    inFlight: async () => Math.max(await inFlight(), busyFrame().keys.length),
    heavyConfigured: executorConfigured,
    heavyPaused: () => readHeavyPause() !== null,
    setHeavyPaused: async (paused) => { await setHeavyPaused(paused, liveHeavyDeps()); },
    pcHeavy: livePcHeavy(),
    report: (r) => reportPower(r),
    // The script kills this process: let the answer leave first.
    turnOff: () => { setTimeout(() => turnDeckOff(), 500); },
  };
}

export async function boxPowerFrame(ws: WebSocket, msg: Extract<ClientMsg, { t: 'box-power-set' }>, deps: BoxPowerDeps = liveBoxPowerDeps()): Promise<void> {
  const r = await setBoxPower(msg, deps);
  if (r) send(ws, r);
  else send(ws, { t: 'error', message: 'pedido inválido de energia' });
}

export const currentPowerReport = (deps: BoxPowerDeps = liveBoxPowerDeps()) => powerReport(deps);
