import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMsg } from '../../../shared/protocol';
import { clearPrsUnavailable, getPrsState, notePrsRefusal, prsDispatch, requestPrs, requestSessionPrs, resetPrsBus, setPrsSender } from './prs-bus';

const sent: ClientMsg[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  sent.length = 0;
  setPrsSender((m) => { sent.push(m); return true; });
});
afterEach(() => {
  resetPrsBus();
  setPrsSender(null);
  vi.useRealTimers();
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
