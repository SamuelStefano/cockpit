import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import type { ServerMsg } from '../../shared/protocol';
import type { BoxPowerDeps } from '../box-power';
import { authorize } from './authz';
import { boxPowerFrame } from './box-power-frames';

const deps: BoxPowerDeps = {
  info: () => undefined, inFlight: async () => 0, heavyConfigured: () => false, heavyPaused: () => false,
  setHeavyPaused: async () => {}, pcHeavy: { available: () => false, paused: () => false, run: async () => true },
  report: () => {}, turnOff: () => { throw new Error('must not turn off'); },
};

describe('box-power-set frame', () => {
  it('answers only the asking socket', async () => {
    const sent: ServerMsg[] = [];
    const ws = { OPEN: 1, readyState: 1, send: (s: string) => { sent.push(JSON.parse(s)); } } as unknown as WebSocket;
    await boxPowerFrame(ws, { t: 'box-power-set', action: 'off', confirm: true, force: true }, deps);
    expect(sent).toEqual([{ t: 'box-power-result', action: 'off', ok: false, code: 'unsupported', inFlight: 0 }]);
    await boxPowerFrame(ws, { t: 'box-power-set', action: 'reboot' as never }, deps);
    expect(sent.at(-1)).toMatchObject({ t: 'error' });
  });

  it('is owner-only on the box: students and non-root admins are refused', () => {
    expect(authorize('student', 'box-power-set', false)).toBe(false);
    expect(authorize('student', 'box-power-set', true)).toBe(false);
    expect(authorize('admin', 'box-power-set', false)).toBe(false);
    expect(authorize('admin', 'box-power-set', true)).toBe(true);
  });
});
