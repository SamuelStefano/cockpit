import { describe, expect, it } from 'vitest';
import { initialWatch, watchReducer } from './watch-state';

const open = watchReducer(initialWatch, { t: 'open', botId: 'ana1' });
const ready = watchReducer(open, { t: 'snapshot', botId: 'ana1', state: 'ready', items: [] });

describe('watchReducer', () => {
  it('starts loading and ignores other bots', () => {
    expect(open.status).toBe('loading');
    expect(watchReducer(open, { t: 'snapshot', botId: 'bob2', state: 'ready', items: [] })).toBe(open);
  });
  it('ignores chunks while loading', () => {
    expect(watchReducer(open, { t: 'chunk', botId: 'ana1', chunk: { kind: 'delta', text: 'x' } })).toBe(open);
  });
  it('joins streamed deltas into one live message', () => {
    let s = watchReducer(ready, { t: 'chunk', botId: 'ana1', chunk: { kind: 'delta', text: 'hi ' } });
    s = watchReducer(s, { t: 'chunk', botId: 'ana1', chunk: { kind: 'delta', text: 'there' } });
    expect(s.items).toHaveLength(1);
    expect(s.items[0]).toMatchObject({ kind: 'message', text: 'hi there' });
  });
  it('updates a command in place by id', () => {
    const cmd = { kind: 'command' as const, id: 't1', command: 'ls', status: 'running' as const };
    let s = watchReducer(ready, { t: 'chunk', botId: 'ana1', chunk: { kind: 'command', item: cmd } });
    s = watchReducer(s, { t: 'chunk', botId: 'ana1', chunk: { kind: 'command', item: { ...cmd, status: 'done', exit: 0 } } });
    expect(s.items).toEqual([{ ...cmd, status: 'done', exit: 0 }]);
  });
  it('resets on close', () => {
    expect(watchReducer(ready, { t: 'close' })).toEqual(initialWatch);
  });
});
