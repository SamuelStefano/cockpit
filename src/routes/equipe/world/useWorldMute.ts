import { useEffect, useState } from 'react';
import { loadMuted, saveMuted } from './sound-logic';
import { setVillageMuted } from './village-audio';
import { isTypingTarget } from './world-v2-layout';

export function useWorldMute(enabled: boolean): { muted: boolean; toggle: () => void } {
  const [muted, setMuted] = useState(() => loadMuted());
  const toggle = () => setMuted((m) => !m);
  useEffect(() => {
    saveMuted(muted);
    setVillageMuted(muted);
  }, [muted]);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'm' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target as HTMLElement | null) || document.querySelector('[aria-modal="true"]')) return;
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
  return { muted, toggle };
}
