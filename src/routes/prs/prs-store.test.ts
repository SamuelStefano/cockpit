import { describe, expect, it } from 'vitest';
import type { PrSummary, PrsSnapshot } from '../../../shared/prs';
import { boxStore } from '../../cockpit/boxes-store';
import { clearStoredPrs, loadStoredSession, loadStoredSnapshot, saveStoredSession, saveStoredSnapshot } from './prs-store';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};
const pr = (n: number) => ({ url: `https://github.com/a/b/pull/${n}`, number: n, repo: 'a/b' }) as PrSummary;
const snap = (n: number): PrsSnapshot => ({ fetchedAt: 1, mine: Array.from({ length: n }, (_, i) => pr(i)), merged: [], review: [], mergedSinceDays: 30, mergedTruncated: false });

describe('prs-store per box', () => {
  it('a list saved under one box is invisible under another', () => {
    const s = mem();
    boxStore.setPref('box-a');
    saveStoredSession('s1', { sessionId: 's1', createdUrls: [], mentionedUrls: [], prs: [pr(1)] }, 5, s);
    expect(loadStoredSession('s1', s)).not.toBeNull();
    boxStore.setPref('box-b');
    expect(loadStoredSession('s1', s)).toBeNull();
    boxStore.setPref('box-a');
    expect(loadStoredSession('s1', s)?.receivedAt).toBe(5);
    boxStore.setPref(null);
  });
});

describe('prs-store', () => {
  it('round-trips a session without its error and loading flags', () => {
    const s = mem();
    saveStoredSession('s1', { sessionId: 's1', createdUrls: [], mentionedUrls: [], prs: [pr(1)], error: 'x', loadingRepos: ['a/b'] }, 5, s);
    const got = loadStoredSession('s1', s);
    expect(got?.receivedAt).toBe(5);
    expect(got?.session.error).toBeUndefined();
    expect(got?.session.prs).toHaveLength(1);
  });

  it('keeps only the 20 most recent sessions', () => {
    const s = mem();
    for (let i = 0; i < 25; i++) saveStoredSession(`s${i}`, { sessionId: `s${i}`, createdUrls: [], mentionedUrls: [], prs: [pr(1)] }, i, s);
    expect(loadStoredSession('s0', s)).toBeNull();
    expect(loadStoredSession('s24', s)).not.toBeNull();
  });

  it('caps list size and refuses a snapshot with an error', () => {
    const s = mem();
    saveStoredSnapshot({ ...snap(1), error: 'boom' }, 1, s);
    expect(loadStoredSnapshot(s)).toBeNull();
    saveStoredSnapshot(snap(500), 1, s);
    expect(loadStoredSnapshot(s)?.snapshot.mine).toHaveLength(120);
  });

  it('tolerates corrupt or foreign shapes', () => {
    const s = mem();
    s.setItem('cockpit.prs.sessions.v1', '{bad');
    s.setItem('cockpit.prs.snapshot.v1', JSON.stringify({ receivedAt: 1, snapshot: { mine: 1 } }));
    expect(loadStoredSession('s1', s)).toBeNull();
    expect(loadStoredSnapshot(s)).toBeNull();
    expect(loadStoredSession('s1', null)).toBeNull();
  });
});

describe('clearStoredPrs', () => {
  it('drops every cockpit.prs.* key on sign-out and leaves the rest alone', () => {
    const data = new Map<string, string>([['cockpit.prs.sessions.v1.local', '{}'], ['cockpit.prs.snapshot.v1.box-a', '{}'], ['relay.box', 'a']]);
    const store = { get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null, removeItem: (k: string) => { data.delete(k); } };
    clearStoredPrs(store);
    expect([...data.keys()]).toEqual(['relay.box']);
  });
});
