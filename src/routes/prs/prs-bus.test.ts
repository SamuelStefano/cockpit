import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { PrSummary, SessionPrs } from '../../../shared/prs';
import { getPrsState, prsDispatch, requestSessionPrs, resetPrsBus, setPrsSender } from './prs-bus';

const pr = (n: number): PrSummary => ({
  url: `https://github.com/acme/web/pull/${n}`, number: n, title: `PR ${n}`, repo: 'acme/web', author: 'ana', state: 'open', isDraft: false,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', headRef: 'f', baseRef: 'main', additions: 1, deletions: 0, changedFiles: 1,
  checks: 'success', review: 'none', mergeable: 'mergeable', risk: 'safe', riskReasons: [],
} as PrSummary);

const frame = (s: Partial<SessionPrs>) => prsDispatch({ t: 'prs-session', session: { sessionId: 's1', createdUrls: [], mentionedUrls: [], ...s } } as never);
const entry = () => getPrsState().sessions.s1!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  resetPrsBus();
  setPrsSender(() => true);
});
afterEach(() => { vi.useRealTimers(); setPrsSender(null); resetPrsBus(); });

describe('session PR list state', () => {
  it('stores the receive time for a complete list', () => {
    frame({ prs: [pr(1)] });
    expect(entry().receivedAt).toBe(Date.now());
    expect(entry().partial).toBe(false);
    expect(entry().stale).toBe(false);
  });

  it('marks a list that came with an error as partial and keeps the old time', () => {
    frame({ prs: [pr(1)] });
    const at = entry().receivedAt;
    vi.advanceTimersByTime(60_000);
    frame({ prs: [pr(1), pr(2)], error: 'boom' });
    expect(entry().partial).toBe(true);
    expect(entry().stale).toBe(false);
    expect(entry().receivedAt).toBe(at);
  });

  it('stays partial after an error-only answer and keeps the list', () => {
    frame({ prs: [pr(1)], error: 'boom' });
    frame({ error: 'again' });
    expect(entry().partial).toBe(true);
    expect(entry().stale).toBe(false);
    expect(entry().session?.prs).toHaveLength(1);
  });

  it('goes stale on an error-only answer over a complete list', () => {
    frame({ prs: [pr(1)] });
    const at = entry().receivedAt;
    frame({ error: 'down' });
    expect(entry().stale).toBe(true);
    expect(entry().partial).toBe(false);
    expect(entry().receivedAt).toBe(at);
    expect(entry().session?.prs).toHaveLength(1);
  });

  it('goes stale when the request times out over a complete list', () => {
    frame({ prs: [pr(1)] });
    requestSessionPrs('s1', true);
    vi.advanceTimersByTime(25_000);
    expect(entry().stale).toBe(true);
    expect(entry().hydrating).toBe(false);
    expect(entry().session?.prs).toHaveLength(1);
  });

  it('timeout over a partial list keeps it partial, not stale', () => {
    frame({ prs: [pr(1)], error: 'boom' });
    requestSessionPrs('s1', true);
    vi.advanceTimersByTime(25_000);
    expect(entry().partial).toBe(true);
    expect(entry().stale).toBe(false);
  });

  it('a count-only frame keeps the list, the flags and the time', () => {
    frame({ prs: [pr(1)] });
    frame({ error: 'down' });
    const at = entry().receivedAt;
    vi.advanceTimersByTime(5_000);
    frame({ createdUrls: ['x'] });
    expect(entry().receivedAt).toBe(at);
    expect(entry().stale).toBe(true);
    expect(entry().session?.prs).toHaveLength(1);
  });

  it('a complete answer clears partial and stale', () => {
    frame({ prs: [pr(1)] });
    frame({ error: 'down' });
    vi.advanceTimersByTime(5_000);
    frame({ prs: [pr(1)] });
    expect(entry().stale).toBe(false);
    expect(entry().receivedAt).toBe(Date.now());
    frame({ prs: [pr(1)], error: 'x' });
    frame({ prs: [pr(1), pr(2)] });
    expect(entry().partial).toBe(false);
  });

  it('an error with no list leaves no flags', () => {
    frame({ error: 'down' });
    expect(entry().session?.prs).toBeUndefined();
    expect(entry().stale).toBeFalsy();
    expect(entry().receivedAt).toBeUndefined();
  });
});
