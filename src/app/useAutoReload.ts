import { useEffect, useRef } from 'react';
import { QUIET_MS, claimAutoReload, domHoldsWork } from './auto-reload';

const TICK_MS = 2000;

export function useAutoReload(entry: string | null, busy: boolean, apply: () => void): void {
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    if (!entry) return;
    let lastInput = Date.now();
    const touched = () => { lastInput = Date.now(); };
    const events = ['keydown', 'pointerdown', 'input', 'compositionstart'] as const;
    for (const e of events) window.addEventListener(e, touched, true);
    const timer = setInterval(() => {
      if (busyRef.current || navigator.onLine === false || domHoldsWork()) return;
      if (document.visibilityState === 'visible' && Date.now() - lastInput < QUIET_MS) return;
      if (claimAutoReload(entry, sessionStorage)) apply();
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, touched, true);
    };
  }, [entry, apply]);
}
