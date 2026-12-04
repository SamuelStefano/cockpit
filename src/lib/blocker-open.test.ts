// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => vi.resetModules());

describe('blocker open requests', () => {
  it('keeps a request from the notification URL until the strip listens, and cleans the URL', async () => {
    window.history.replaceState(null, '', '/?blockers=1&x=2');
    const { onBlockersOpen } = await import('./blocker-open');
    expect(window.location.search).toBe('?x=2');
    const open = vi.fn();
    onBlockersOpen(open)();
    onBlockersOpen(open)();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens on a service worker message', async () => {
    window.history.replaceState(null, '', '/');
    const worker = new EventTarget();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: worker });
    const { onBlockersOpen, BLOCKER_OPEN_MESSAGE } = await import('./blocker-open');
    const open = vi.fn();
    onBlockersOpen(open);
    expect(open).not.toHaveBeenCalled();
    worker.dispatchEvent(new MessageEvent('message', { data: { type: BLOCKER_OPEN_MESSAGE } }));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
