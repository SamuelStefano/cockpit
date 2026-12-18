import { describe, expect, it } from 'vitest';
import type { TeamMessage } from '../../../../shared/team-messages';
import { dayLabel, feedBots, filterFeed, groupThreads, isLongText, THREAD_GAP_MS } from './thread-feed';

const msg = (id: string, from: string, to: string, ts: number, text = 'oi'): TeamMessage => ({ id, from, to, text, ts, status: 'delivered', hop: 1 });
const MIN = 60_000;

describe('groupThreads', () => {
  it('joins both directions of a pair while replies stay close in time', () => {
    const t = groupThreads([msg('m1', 'otto', 'arthur', 0), msg('m2', 'arthur', 'otto', 5 * MIN), msg('m3', 'otto', 'arthur', 20 * MIN)]);
    expect(t).toHaveLength(1);
    expect(t[0].items.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(t[0].pair).toEqual(['arthur', 'otto']);
  });

  it('starts a new thread after a long silence and keeps the key of its first message', () => {
    const t = groupThreads([msg('m1', 'otto', 'arthur', 0), msg('m2', 'otto', 'arthur', THREAD_GAP_MS + 1)]);
    expect(t.map((x) => x.key)).toEqual(['m2', 'm1']);
  });

  it('puts the thread with the newest message on top, even when it started first', () => {
    const t = groupThreads([msg('m1', 'otto', 'arthur', 0), msg('m2', 'iris', 'ada', MIN), msg('m3', 'arthur', 'otto', 2 * MIN)]);
    expect(t.map((x) => x.key)).toEqual(['m1', 'm2']);
    expect(t[0].lastTs).toBe(2 * MIN);
  });

  it('accepts an unsorted log', () => {
    const t = groupThreads([msg('m2', 'otto', 'arthur', MIN), msg('m1', 'arthur', 'otto', 0)]);
    expect(t[0].items.map((m) => m.id)).toEqual(['m1', 'm2']);
  });
});

describe('filterFeed', () => {
  const log = [msg('m1', 'otto', 'arthur', 0, 'CI quebrou'), msg('m2', 'iris', 'ada', 1, 'disco cheio')];
  const nameOf = (id: string) => ({ otto: 'Otto', arthur: 'Arthur', iris: 'Íris', ada: 'Ada' }[id] ?? id);

  it('keeps only messages of the chosen bot', () => {
    expect(filterFeed(log, { botId: 'ada' }, nameOf).map((m) => m.id)).toEqual(['m2']);
  });

  it('searches the text and the names, ignoring case', () => {
    expect(filterFeed(log, { query: 'ci' }, nameOf).map((m) => m.id)).toEqual(['m1']);
    expect(filterFeed(log, { query: 'íris' }, nameOf).map((m) => m.id)).toEqual(['m2']);
    expect(filterFeed(log, { query: '  ' }, nameOf)).toHaveLength(2);
  });

  it('lists every bot that appears in the log once', () => {
    expect(feedBots(log).sort()).toEqual(['ada', 'arthur', 'iris', 'otto']);
  });
});

describe('labels', () => {
  it('reads days in São Paulo time', () => {
    const now = Date.UTC(2026, 11, 18, 15);
    expect(dayLabel(Date.UTC(2026, 11, 18, 4), now)).toBe('Hoje');
    expect(dayLabel(Date.UTC(2026, 11, 18, 2), now)).toBe('Ontem');
    expect(dayLabel(Date.UTC(2026, 11, 10, 15), now)).toBe('10/12');
  });

  it('collapses only long or many-line text', () => {
    expect(isLongText('curto')).toBe(false);
    expect(isLongText('a\nb\nc\nd')).toBe(true);
    expect(isLongText('x'.repeat(300))).toBe(true);
  });
});
