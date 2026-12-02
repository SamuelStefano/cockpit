import { describe, expect, it } from 'vitest';
import { MONITOR_LINE_MAX, MONITOR_MAX_LINES, type MonitorSnapshot } from './bot-monitor';
import type { ClientMsg, ServerMsg } from './protocol';

describe('bot monitor contract', () => {
  it('frames are part of the wire protocol', () => {
    const get: ClientMsg = { t: 'bot-monitor-get', botId: 'b1' };
    const snapshot: MonitorSnapshot = { botId: 'b1', status: 'live', lines: [{ id: 'l1', kind: 'tool', tool: 'shell', text: 'ls', at: 1 }] };
    const out: ServerMsg = { t: 'bot-monitor', snapshot };
    expect(get.t).toBe('bot-monitor-get');
    expect(out.t).toBe('bot-monitor');
  });

  it('caps stay bounded', () => {
    expect(MONITOR_MAX_LINES).toBeLessThanOrEqual(500);
    expect(MONITOR_LINE_MAX).toBeLessThanOrEqual(8_000);
  });
});
