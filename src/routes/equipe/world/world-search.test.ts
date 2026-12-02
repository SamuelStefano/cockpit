import { describe, expect, it } from 'vitest';
import { searchBots } from './world-search';

const bots = [
  { id: 'iris', name: 'Íris', label: 'Tech Lead' },
  { id: 'ada', name: 'Ada', label: 'Infra' },
  { id: 'lia', name: 'Lia', label: 'Designer da Íris' },
  { id: 'qa', name: 'QA', label: 'Tester' },
];

describe('searchBots', () => {
  it('returns nothing for an empty query', () => {
    expect(searchBots(bots, '  ')).toEqual([]);
  });
  it('ignores case and accents', () => {
    expect(searchBots(bots, 'iris').map((b) => b.id)).toEqual(['iris', 'lia']);
  });
  it('ranks name prefix, then name substring, then role', () => {
    expect(searchBots(bots, 'a').map((b) => b.id)).toEqual(['ada', 'lia', 'qa', 'iris']);
  });
  it('matches the role and respects the limit', () => {
    expect(searchBots(bots, 'tech').map((b) => b.id)).toEqual(['iris']);
    expect(searchBots(bots, 'a', 2)).toHaveLength(2);
  });
});
