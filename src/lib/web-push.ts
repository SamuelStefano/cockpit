import type { ClientMsg } from '../../shared/protocol';
import { inDesktopApp } from './desktop';
import { inShell } from './shell';

export type PushState = 'unsupported' | 'off' | 'blocked' | 'other-box' | 'on';

export function pushSupported(): boolean {
  return !inShell() && !inDesktopApp() && typeof Notification !== 'undefined' && typeof window !== 'undefined' && 'PushManager' in window && 'serviceWorker' in navigator;
}

export function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const bin = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sameKey(have: ArrayBuffer | null | undefined, want: Uint8Array): boolean {
  if (!have) return false;
  const a = new Uint8Array(have);
  return a.length === want.length && a.every((v, i) => v === want[i]);
}

export async function syncPush(key: string, send: (m: ClientMsg) => boolean, interactive = false): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  try {
    const permission = interactive ? await Notification.requestPermission() : Notification.permission;
    if (permission === 'denied') return 'blocked';
    if (permission !== 'granted') return 'off';
    const registration = await navigator.serviceWorker.ready;
    const want = decodeKey(key);
    let sub = await registration.pushManager.getSubscription();
    if (sub && !sameKey(sub.options.applicationServerKey, want)) {
      if (!interactive) return 'other-box';
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
    return send({ t: 'blocker-push-subscribe', endpoint: sub.endpoint }) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}
