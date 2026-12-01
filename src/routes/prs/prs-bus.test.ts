import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrSummary, SessionPrs } from '../../../shared/prs';
import type { ClientMsg } from '../../../shared/protocol';
import { clearPrsUnavailable, getPrsState, notePrsRefusal, prsDispatch, requestPrDetail, requestPrs, requestSessionPrs, resetPrsBus, setPrsSender } from './prs-bus';

const sent: ClientMsg[] = [];

const pr = (n: number): PrSummary => ({
  url: `https://github.com/acme/web/pull/${n}`, number: n, title: `PR ${n}`, repo: 'acme/web', author: 'ana', state: 'open', isDraft: false,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', headRef: 'f', baseRef: 'main', additions: 1, deletions: 0, changedFiles: 1,
  checks: 'success', review: 'none', mergeable: 'ok', risk: 'safe', riskReasons: [],
} as PrSummary);

const frame = (s: Partial<SessionPrs>) => prsDispatch({ t: 'prs-session', session: { sessionId: 's1', createdUrls: [], mentionedUrls: [], ...s } } as never);
const entry = () => getPrsState().sessions.s1!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } });
  resetPrsBus();
  sent.length = 0;
  setPrsSender((m) => { sent.push(m); return true; });
});
afterEach(() => {
  resetPrsBus();
  setPrsSender(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

describe('PR list that never answers', () => {
  it('stops loading with a timeout state instead of spinning forever', () => {
    requestPrs();
    expect(getPrsState().loading).toBe(true);
    vi.advanceTimersByTime(20_001);
    expect(getPrsState().loading).toBe(false);
    expect(getPrsState().unavailable).toBe('timeout');
  });

  it('keeps the last snapshot on screen when a refresh times out', () => {
    prsDispatch({ t: 'prs', snapshot: { fetchedAt: 1, mine: [], merged: [], review: [], mergedSinceDays: 7, mergedTruncated: false } });
    requestPrs(true);
    vi.advanceTimersByTime(20_001);
    expect(getPrsState().loading).toBe(false);
    expect(getPrsState().unavailable).toBeNull();
  });

  it('clears the timer and the flag once the box answers', () => {
    requestPrs();
    prsDispatch({ t: 'prs', snapshot: { fetchedAt: 1, mine: [], merged: [], review: [], mergedSinceDays: 7, mergedTruncated: false } });
    vi.advanceTimersByTime(30_000);
    expect(getPrsState().loading).toBe(false);
    expect(getPrsState().unavailable).toBeNull();
  });
});

describe('PR frames refused by an older box', () => {
  it('turns a refusal that names a PR frame into a refused state, without a toast', () => {
    requestPrs();
    expect(notePrsRefusal('prs-get')).toBe(true);
    expect(getPrsState().loading).toBe(false);
    expect(getPrsState().unavailable).toBe('refused');
  });

  it('leaves alone a refusal of another frame, or one that names none, even right after a PR ask', () => {
    requestPrs();
    expect(notePrsRefusal('list-archived')).toBe(false);
    expect(notePrsRefusal(undefined)).toBe(false);
    expect(getPrsState().unavailable).toBeNull();
  });

  it('stops asking per chat while refused, and asks again after a retry', () => {
    requestPrs();
    notePrsRefusal('prs-get');
    sent.length = 0;
    expect(requestSessionPrs('s1', false)).toBe(false);
    expect(requestPrs()).toBe(false);
    expect(sent).toHaveLength(0);
    expect(requestPrs(true)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(getPrsState().unavailable).toBeNull();
  });

  it('stops a hydrating chat panel when the refusal lands', () => {
    requestSessionPrs('s1', true);
    notePrsRefusal('prs-get');
    expect(getPrsState().sessions.s1.hydrating).toBe(false);
  });

  it('resets on a new connection', () => {
    requestPrs();
    notePrsRefusal('prs-get');
    clearPrsUnavailable();
    expect(getPrsState().unavailable).toBeNull();
  });
});

describe('detail does not wait for the list', () => {
  it('asks for and receives a PR detail while a slow repo is still loading', () => {
    requestSessionPrs('s1', true);
    frame({ prs: [pr(1)], loadingRepos: ['acme/slow'] });
    expect(entry().hydrating).toBe(true);
    expect(requestPrDetail(pr(1).url)).toBe(true);
    expect(sent.at(-1)).toMatchObject({ t: 'prs-detail-get', url: pr(1).url });
    prsDispatch({ t: 'prs-detail', url: pr(1).url, detail: { ...pr(1), body: 'b', files: [], filesTruncated: false, checkRuns: [], comments: [], threads: [], commits: [], commitCount: 0 } } as never);
    expect(getPrsState().details[pr(1).url]?.detail?.body).toBe('b');
    expect(entry().hydrating).toBe(true);
  });
});

describe('instant paint and progressive frames', () => {
  it('paints the stored list at once and keeps its time while refreshing', () => {
    frame({ prs: [pr(1)] });
    const at = entry().receivedAt;
    resetPrsBus();
    vi.setSystemTime(new Date('2026-12-01T12:30:00Z'));
    requestSessionPrs('s1', true);
    expect(entry().session?.prs?.map((p) => p.number)).toEqual([1]);
    expect(entry().receivedAt).toBe(at);
    expect(entry().hydrating).toBe(true);
  });

  it('paints the stored global snapshot before the box answers', () => {
    const snapshot = { fetchedAt: 1, mine: [pr(2)], merged: [], review: [], mergedSinceDays: 30, mergedTruncated: false };
    prsDispatch({ t: 'prs', snapshot });
    const at = getPrsState().snapshotAt;
    resetPrsBus();
    requestPrs();
    expect(getPrsState().snapshot?.mine[0]?.number).toBe(2);
    expect(getPrsState().snapshotAt).toBe(at);
  });

  it('keeps hydrating on a progress frame and holds the PRs of repos still loading', () => {
    frame({ prs: [pr(1), { ...pr(5), repo: 'acme/slow' }] });
    requestSessionPrs('s1', true);
    frame({ prs: [pr(1)], loadingRepos: ['acme/slow'] });
    expect(entry().hydrating).toBe(true);
    expect(entry().session?.prs?.map((p) => p.number)).toEqual([1, 5]);
    expect(entry().receivedAt).toBe(Date.now() - 0);
    vi.setSystemTime(new Date('2026-12-01T12:00:09Z'));
    frame({ prs: [pr(1), { ...pr(5), repo: 'acme/slow' }] });
    expect(entry().hydrating).toBe(false);
    expect(entry().receivedAt).toBe(Date.now());
  });

  it('ignores corrupt storage', () => {
    localStorage.setItem('cockpit.prs.sessions.v1', '{nope');
    localStorage.setItem('cockpit.prs.snapshot.v1', '[1');
    expect(requestSessionPrs('s1', true)).toBe(true);
    expect(requestPrs()).toBe(true);
    expect(entry().session).toBeNull();
  });
});
