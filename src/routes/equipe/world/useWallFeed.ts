import { useEffect, useState } from 'react';
import { WALL_POLL_MS } from './world-wall';

const isShown = (): boolean => document.visibilityState !== 'hidden';

// Polls only while someone can actually see the wall.
export function useWallFeed(active: boolean, onGet: (() => void) | undefined): void {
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
}
