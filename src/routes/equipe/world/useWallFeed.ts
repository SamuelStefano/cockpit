import { useEffect, useState } from 'react';
import { WALL_POLL_MS } from './world-wall';

const isShown = (): boolean => document.visibilityState !== 'hidden';

// Polls only while someone can actually see the wall.
// Returns whether it is polling right now.
export function useWallFeed(active: boolean, onGet: (() => void) | undefined): boolean {
  const [shown, setShown] = useState(isShown);
  useEffect(() => {
    const onChange = () => setShown(isShown());
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  useEffect(() => {
    if (!active || !shown || !onGet) return;
    onGet();
    const id = setInterval(onGet, WALL_POLL_MS);
    return () => clearInterval(id);
  }, [active, shown, onGet]);
  return active && shown;
}
