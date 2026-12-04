import { useState } from 'react';

export type PowerAsk = 'pause' | 'off';

export function useBoxPower(onPauseHeavy: (paused: boolean) => void, onDeckOff: (force: boolean) => void, inFlight: number) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<PowerAsk | null>(null);
  return {
    open, asking,
    toggle: () => setOpen((v) => !v),
    ask: setAsking,
    cancel: () => setAsking(null),
    confirm: () => {
      if (asking === 'pause') onPauseHeavy(true);
      if (asking === 'off') onDeckOff(inFlight > 0);
      setAsking(null);
      setOpen(false);
    },
    resume: () => { onPauseHeavy(false); setOpen(false); },
  };
}
