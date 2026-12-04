import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import type { Blocker } from '../../shared/blockers';
import { loadPref, savePref } from '../lib/persist';
import { notifyBlocker } from '../lib/notify';
import { syncPush, type PushState } from '../lib/web-push';

export const BLOCKER_STALE_MS = 10_000;

export interface BlockersApi {
  items: Blocker[];
  visible: boolean;
  unavailable: boolean;
  push: PushState;
  onEnablePush: () => void;
  onRetry: () => void;
}

export function unseenBlockers(items: Blocker[], seen: string[]): Blocker[] {
  return items.filter((b) => !seen.includes(b.id));
}

export function useBlockers(send: (m: ClientMsg) => boolean, box: string | null) {
  const [items, setItems] = useState<Blocker[]>([]);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const [denied, setDenied] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [push, setPush] = useState<PushState>('unsupported');
  const pushKey = useRef<string | null>(null);
  const pushRef = useRef<PushState>('unsupported');
  const fresh = useRef(false);
  const synced = useRef(false);

  const applyPush = useCallback((interactive: boolean) => {
    if (!pushKey.current) return;
    void syncPush(pushKey.current, send, interactive).then((state) => { pushRef.current = state; setPush(state); });
  }, [send]);

  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t === 'error' && msg.denied?.startsWith('blocker-')) { setDenied(true); return true; }
    if (msg.t !== 'blockers') return false;
    fresh.current = true;
    setStale(false);
    setDenied(false);
    setFailed(!!msg.failed);
    if (msg.failed) return true;
    setItems(msg.items);
    pushKey.current = msg.pushKey ?? null;
    if (!synced.current) { synced.current = true; applyPush(false); }
    const pref = `blockers.notified.${box ?? ''}`;
    const added = unseenBlockers(msg.items, loadPref<string[]>(pref, []));
    savePref(pref, msg.items.map((b) => b.id));
    if (pushRef.current !== 'on') for (const b of added) notifyBlocker(b.owner, b.text, b.id);
    return true;
  }, [applyPush, box]);

  const api: BlockersApi = {
    items,
    visible: allowed && !denied,
    unavailable: failed || stale,
    push,
    onEnablePush: useCallback(() => applyPush(true), [applyPush]),
    onRetry: useCallback(() => { send({ t: 'blocker-get' }); }, [send]),
  };
  const sync = useCallback((enabled: boolean, connected: boolean) => {
    setAllowed(enabled);
    if (!enabled) return undefined;
    fresh.current = false;
    synced.current = false;
    if (connected) send({ t: 'blocker-get' });
    const timer = setTimeout(() => { if (!fresh.current) setStale(true); }, BLOCKER_STALE_MS);
    return () => clearTimeout(timer);
  }, [send]);

  return { api, onMsg, sync };
}
