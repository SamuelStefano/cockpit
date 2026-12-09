import { describe, expect, it, vi } from 'vitest';
import type { PeekSocket } from './box-peek';
import { requestBoxPower } from './box-power';

const BOX = '11111111-1111-4111-8111-111111111111';

function fakeSocket() {
  const sent: string[] = [];
  const s: PeekSocket & { sent: string[]; closed: boolean } = {
    onopen: null, onmessage: null, onclose: null, sent, closed: false,
    send: (d) => { sent.push(d); },
    close: () => { s.closed = true; },
  };
  return s;
}
const msg = (s: PeekSocket, m: unknown) => s.onmessage?.({ data: JSON.stringify(m) } as MessageEvent);

describe('requestBoxPower', () => {
  it('dials the target box, sends one frame and resolves with its answer', async () => {
    const s = fakeSocket();
    const dial = vi.fn(() => s);
    const p = requestBoxPower(BOX, { action: 'off', confirm: true }, { isEnrolled: async () => true, dial });
    await vi.waitFor(() => expect(s.onopen).not.toBeNull());
    s.onopen?.(new Event('open'));
    expect(dial).toHaveBeenCalledWith(BOX);
    expect(JSON.parse(s.sent[0])).toEqual({ t: 'box-power-set', action: 'off', confirm: true });
    msg(s, { t: 'sessions', items: [] });
    msg(s, { t: 'box-power-result', action: 'off', ok: false, code: 'in-flight', inFlight: 1 });
    expect(await p).toEqual({ result: { t: 'box-power-result', action: 'off', ok: false, code: 'in-flight', inFlight: 1 }, error: null });
    expect(s.closed).toBe(true);
  });

  it('never dials a box this browser is not enrolled with', async () => {
    const dial = vi.fn();
    expect(await requestBoxPower(BOX, { action: 'pause-heavy' }, { isEnrolled: async () => false, dial })).toEqual({ result: null, error: 'not-enrolled' });
    expect(dial).not.toHaveBeenCalled();
  });

  it('reports a refusal, a close before the answer and a timeout', async () => {
    const a = fakeSocket();
    const pa = requestBoxPower(BOX, { action: 'off', force: true }, { isEnrolled: async () => true, dial: () => a });
    await vi.waitFor(() => expect(a.onopen).not.toBeNull());
    a.onopen?.(new Event('open'));
    expect(JSON.parse(a.sent[0])).toEqual({ t: 'box-power-set', action: 'off', force: true });
    msg(a, { t: 'error', message: 'sem permissão', denied: 'box-power-set' });
    expect((await pa).error).toBe('denied');

    const b = fakeSocket();
    const pb = requestBoxPower(BOX, { action: 'resume-heavy' }, { isEnrolled: async () => true, dial: () => b });
    await vi.waitFor(() => expect(b.onclose).not.toBeNull());
    b.onclose?.({} as CloseEvent);
    expect((await pb).error).toBe('closed');

    const c = fakeSocket();
    expect((await requestBoxPower(BOX, { action: 'pause-heavy' }, { isEnrolled: async () => true, dial: () => c, timeoutMs: 10 })).error).toBe('timeout');
    expect(c.closed).toBe(true);
  });
});
