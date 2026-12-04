import { useEffect, useRef, useState } from 'react';
import type { VillagePanel } from '../../../../shared/village-panel';
import { PANEL_POLL_MS, PANEL_STALE_MS, type PanelFeed } from './world-panel';

const isShown = (): boolean => document.visibilityState !== 'hidden';

export function useVillagePanelFeed(connected: boolean, panel: VillagePanel | null, onGet: (() => void) | undefined): PanelFeed {
  const [shown, setShown] = useState(isShown);
  const [now, setNow] = useState(() => Date.now());
  const atMount = useRef(panel);
  const [received, setReceived] = useState<{ panel: VillagePanel; at: number } | null>(null);
  const [askedAt, setAskedAt] = useState(() => Date.now());
  useEffect(() => {
    const onChange = () => setShown(isShown());
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  useEffect(() => {
    if (!connected || !shown || !onGet) return;
    setAskedAt(Date.now());
    setNow(Date.now());
    onGet();
    const poll = setInterval(onGet, PANEL_POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [connected, shown, onGet]);
  useEffect(() => {
    if (!panel || panel === atMount.current) return;
    const at = Date.now();
    setReceived({ panel, at });
    setNow(at);
  }, [panel]);
  if (!connected || !onGet) return { status: 'offline' };
  if (received && now - received.at <= PANEL_STALE_MS) return { status: 'live', panel: received.panel, receivedAt: received.at, now };
  return { status: now - (received?.at ?? askedAt) > PANEL_STALE_MS ? 'offline' : 'loading' };
}
