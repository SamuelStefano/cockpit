// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeKey, syncPush } from './web-push';

const KEY = 'BAEC';

function browser(permission: NotificationPermission, existing: ArrayBuffer | null = null) {
  const unsubscribe = vi.fn(async () => true);
  const subscribe = vi.fn(async () => ({ endpoint: 'https://fcm.googleapis.com/new' }));
  const getSubscription = vi.fn(async () => (existing ? { endpoint: 'https://fcm.googleapis.com/old', options: { applicationServerKey: existing }, unsubscribe } : null));
  vi.stubGlobal('Notification', { permission, requestPermission: async () => permission });
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ pushManager: { getSubscription, subscribe } }) } });
  return { subscribe, unsubscribe };
}

afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'serviceWorker'); });

describe('syncPush', () => {
  it('is unsupported without a service worker', async () => {
    expect(await syncPush(KEY, () => true)).toBe('unsupported');
  });

  it('subscribes and registers the endpoint on the box', async () => {
    browser('granted');
    const send = vi.fn(() => true);
    expect(await syncPush(KEY, send)).toBe('on');
    expect(send).toHaveBeenCalledWith({ t: 'blocker-push-subscribe', endpoint: 'https://fcm.googleapis.com/new' });
  });

  it('does not subscribe without permission', async () => {
    const { subscribe } = browser('default');
    expect(await syncPush(KEY, () => true)).toBe('off');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('moves the subscription from another box only when the person asks', async () => {
    const { unsubscribe } = browser('granted', new Uint8Array([9, 9, 9]).buffer);
    expect(await syncPush(KEY, () => true)).toBe('other-box');
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(await syncPush(KEY, () => true, true)).toBe('on');
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('reuses a subscription made with this box key', async () => {
    const { subscribe } = browser('granted', decodeKey(KEY).buffer);
    expect(await syncPush(KEY, () => true)).toBe('on');
    expect(subscribe).not.toHaveBeenCalled();
  });
});
