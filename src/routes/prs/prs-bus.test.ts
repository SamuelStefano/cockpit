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
  it('turns a generic "sem permissão" right after a PR ask into a refused state, without a toast', () => {
    requestPrs();
    expect(notePrsRefusal('sem permissão')).toBe(true);
    expect(getPrsState().loading).toBe(false);
    expect(getPrsState().unavailable).toBe('refused');
  });

  it('leaves a refusal alone when no PR ask is recent or the text is something else', () => {
    expect(notePrsRefusal('sem permissão')).toBe(false);
    requestPrs();
    expect(notePrsRefusal('fila cheia')).toBe(false);
    expect(notePrsRefusal('sem permissão', Date.now() + 60_000)).toBe(false);
  });

  it('stops asking per chat while refused, and asks again after a retry', () => {
    requestPrs();
    notePrsRefusal('sem permissão');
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
    notePrsRefusal('sem permissão');
    expect(getPrsState().sessions.s1.hydrating).toBe(false);
  });

  it('resets on a new connection', () => {
    requestPrs();
    notePrsRefusal('sem permissão');
    clearPrsUnavailable();
    expect(getPrsState().unavailable).toBeNull();
  });
});
