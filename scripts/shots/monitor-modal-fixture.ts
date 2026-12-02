import type { MonitorLine, MonitorStatus } from '../../shared/bot-monitor';

const L = (id: string, kind: MonitorLine['kind'], text: string, tool?: MonitorLine['tool']): MonitorLine => ({ id, kind, text, at: 1, ...(tool ? { tool } : {}) });

export const LINES: MonitorLine[] = [
  L('1', 'user', 'Fake request: please tidy the demo fixtures and run the sample checks.'),
  L('2', 'thinking', 'Fake reasoning: first list the files, then edit the demo module, then run the sample test.'),
  L('3', 'assistant', 'Sure. I will start by listing the demo files and then update the example module.'),
  L('4', 'tool', 'ls -la /tmp/demo && echo fake-output', 'shell'),
  L('5', 'tool', 'src/demo/example.ts (+4 -1)', 'edit'),
  L('6', 'tool', 'src/demo/README.fake.md', 'read'),
  L('7', 'tool', 'https://example.com/docs/fake-page', 'web'),
  L('8', 'tool', 'fake-server.list_items {"limit":5}', 'mcp'),
  L('9', 'tool', 'Explore: find usages of fakeHelper across the demo tree', 'agent'),
  L('10', 'tool', 'node /tmp/demo/very/long/path/that/keeps/going/and/going/without/any/spaces/at/all/fake-script-with-a-really-long-name-0123456789abcdefghijklmnopqrstuvwxyz.mjs --flag=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'shell'),
  L('11', 'assistant', 'Done. This is a deliberately long assistant sentence meant to wrap across several lines on narrow screens so that we can confirm nothing overflows horizontally in the monitor body.'),
];

export function fixture(view: string): { lines: MonitorLine[]; status: MonitorStatus; error?: string } {
  if (view === 'loading') return { lines: [], status: 'loading' };
  if (view === 'nosession') return { lines: [], status: 'no-session' };
  if (view === 'denied') return { lines: [], status: 'denied' };
  return { lines: LINES, status: 'live' };
}
