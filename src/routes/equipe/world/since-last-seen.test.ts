import { describe, expect, it } from 'vitest';
import { lastSeenKey, loadLastSeen, MIN_AWAY_MS, saveLastSeen, sinceLastSeen, visitBaseline, type SeenSnapshot } from './since-last-seen';

const snap = (items: string[], working: string[] = [], at = 1): SeenSnapshot => ({
  at,
  items: items.map((k) => ({ key: k, title: `T ${k}` })),
  working: working.map((id) => ({ id, name: id.toUpperCase() })),
});

describe('sinceLastSeen', () => {
  it('returns null on first visit', () => {
    expect(sinceLastSeen(snap(['a']), null)).toBeNull();
  });
  it('returns null when the feed is not live', () => {
    expect(sinceLastSeen(null, snap(['a']))).toBeNull();
  });
  it('returns null when nothing changed', () => {
    expect(sinceLastSeen(snap(['a'], ['x']), snap(['a'], ['x']))).toBeNull();
  });
  it('counts resolved, new and finished with short lines', () => {
    const s = sinceLastSeen(snap(['b', 'c']), snap(['a', 'b'], ['x']));
    expect(s).toMatchObject({ resolved: 1, added: 1, finished: 1 });
    expect(s?.lines).toEqual(['1 resolvido · 1 novo · 1 bot terminou', 'Resolvido: T a', 'Novo: T c', 'X terminou']);
  });
  it('caps the detail lines', () => {
    const s = sinceLastSeen(snap([]), snap(['1', '2', '3', '4', '5', '6']));
    expect(s?.resolved).toBe(6);
    expect(s?.lines).toHaveLength(5);
  });
});

describe('visitBaseline', () => {
  it('requires the minimum absence', () => {
    const stored = snap(['a'], [], 1000);
    expect(visitBaseline(null, 1000)).toBeNull();
    expect(visitBaseline(stored, 1000 + MIN_AWAY_MS - 1)).toBeNull();
    expect(visitBaseline(stored, 1000 + MIN_AWAY_MS)).toEqual(stored);
  });
  it('keeps the undismissed baseline across a short revisit', () => {
    const baseline = snap(['old']);
    expect(visitBaseline({ ...snap(['a'], [], 1000), baseline }, 2000)).toEqual(baseline);
  });
});

describe('last seen storage', () => {
  it('round-trips per user and ignores corrupt data', () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveLastSeen(snap(['a']), 'u1', st);
    expect(loadLastSeen('u1', st)?.items).toHaveLength(1);
    expect(loadLastSeen('u2', st)).toBeNull();
    mem.set(lastSeenKey('u1'), '{bad');
    expect(loadLastSeen('u1', st)).toBeNull();
  });
});
