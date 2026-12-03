import { useState } from 'react';

export function useDeckOff(inFlight: number, onDeckOff: (force: boolean) => void) {
  const [confirming, setConfirming] = useState(false);
  return {
    confirming,
    ask: () => setConfirming(true),
    cancel: () => setConfirming(false),
    // Forced only when the dialog showed the turns that will be cut.
    confirm: () => { setConfirming(false); onDeckOff(inFlight > 0); },
  };
}
