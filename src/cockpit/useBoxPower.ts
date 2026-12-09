import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoxPowerAction } from '../../shared/box-power';
import { requestBoxPower, type BoxPowerOutcome, type BoxPowerRequest } from './box-power';
import { dial, isEnrolled } from './useBoxPeek';

export interface BoxPowerState extends BoxPowerOutcome {
  box: string | null;
  action: BoxPowerAction | null;
  pending: boolean;
}

const IDLE: BoxPowerState = { box: null, action: null, pending: false, result: null, error: null };

// Sends one box-power-set to `box` over its own short-lived connection and keeps
// the last answer. A new request replaces the shown one.
export function useBoxPower() {
  const [state, setState] = useState<BoxPowerState>(IDLE);
  const seq = useRef(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const run = useCallback(async (box: string, req: BoxPowerRequest): Promise<BoxPowerOutcome> => {
    const mine = ++seq.current;
    setState({ box, action: req.action, pending: true, result: null, error: null });
    const out = await requestBoxPower(box, req, { isEnrolled, dial });
    if (alive.current && mine === seq.current) setState({ box, action: req.action, pending: false, ...out });
    return out;
  }, []);
  const reset = useCallback(() => { seq.current++; setState(IDLE); }, []);

  return { ...state, run, reset };
}
