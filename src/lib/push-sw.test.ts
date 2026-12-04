import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

function load(windows: { focus: () => void; postMessage: (m: unknown) => void }[]) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = {
    addEventListener: (t: string, fn: (e: unknown) => void) => { handlers[t] = fn; },
    registration: { showNotification: vi.fn(async () => {}) },
    clients: { matchAll: async () => windows, openWindow: vi.fn(async () => {}) },
  };
  new Function('self', readFileSync(join(process.cwd(), 'public/push-sw.js'), 'utf8'))(self);
  const fire = async (type: string, extra: object = {}) => {
    let waited: unknown;
    handlers[type]({ ...extra, waitUntil: (p: unknown) => { waited = p; } });
    await waited;
  };
  return { self, fire };
}

describe('push service worker', () => {
  it('shows a generic notification, with no blocker text', async () => {
    const { self, fire } = load([]);
    await fire('push');
    expect(self.registration.showNotification).toHaveBeenCalledWith('Deck: precisa de você', expect.objectContaining({ tag: 'deck-blocker' }));
  });

  it('focuses an open Deck or opens one, asking for the strip, on tap', async () => {
    const focus = vi.fn();
    const postMessage = vi.fn();
    const open = load([{ focus, postMessage }]);
    await open.fire('notificationclick', { notification: { tag: 'deck-blocker', close: () => {} } });
    expect(focus).toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalledWith({ type: 'deck-open-blockers' });
    const closed = load([]);
    await closed.fire('notificationclick', { notification: { tag: 'deck-blocker', close: () => {} } });
    expect(closed.self.clients.openWindow).toHaveBeenCalledWith('/?blockers=1');
  });
});
