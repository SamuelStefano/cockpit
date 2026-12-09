import { parseBoxPowerResult, type BoxPowerAction, type BoxPowerResult } from '../../shared/box-power';
import type { PeekSocket } from './box-peek';

export type BoxPowerError = 'not-enrolled' | 'denied' | 'timeout' | 'closed';

export interface BoxPowerOutcome {
  result: BoxPowerResult | null;
  error: BoxPowerError | null;
}

export interface BoxPowerRequest {
  action: BoxPowerAction;
  confirm?: boolean;
  force?: boolean;
}

export interface BoxPowerDialDeps {
  isEnrolled: (box: string) => Promise<boolean>;
  dial: (box: string) => PeekSocket;
  timeoutMs?: number;
}

const TIMEOUT_MS = 20_000;

// One short-lived connection to the target box, through the same authenticated
// (and sealed) path as any tab: the relay never sends a command on its own.
export async function requestBoxPower(box: string, req: BoxPowerRequest, deps: BoxPowerDialDeps): Promise<BoxPowerOutcome> {
  if (!(await deps.isEnrolled(box).catch(() => false))) return { result: null, error: 'not-enrolled' };
  const frame = JSON.stringify({ t: 'box-power-set', action: req.action, ...(req.confirm ? { confirm: true } : {}), ...(req.force ? { force: true } : {}) });
  return new Promise((resolve) => {
    const s = deps.dial(box);
    let done = false;
    const finish = (o: BoxPowerOutcome) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      s.onopen = s.onmessage = s.onclose = null;
      try { s.close(1000, 'box power done'); } catch { /* already closed */ }
      resolve(o);
    };
    const timer = setTimeout(() => finish({ result: null, error: 'timeout' }), deps.timeoutMs ?? TIMEOUT_MS);
    s.onopen = () => s.send(frame);
    s.onmessage = (ev) => {
      let m: Record<string, unknown>;
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (m.t === 'error' && m.denied === 'box-power-set') { finish({ result: null, error: 'denied' }); return; }
      const r = parseBoxPowerResult(m);
      if (r && r.action === req.action) finish({ result: r, error: null });
    };
    // An answered 'off' closes the link soon after; only a close before the answer is an error.
    s.onclose = () => finish({ result: null, error: 'closed' });
  });
}
