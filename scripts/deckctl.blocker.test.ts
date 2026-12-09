import { describe, expect, it } from 'vitest';
import { formatBlockers, matchBlocker, parseBlockerAdd } from './deckctl.mts';

const team = [{ id: 'abcd1234', name: 'Ada' }];
const item = { id: 'aaaabbbbcccc', owner: 'Ada', text: 'approve', at: 0 };

describe('deckctl blocker', () => {
  it('parses add and resolves the owner to the bot name', () => {
    expect(parseBlockerAdd(team, ['approve the PR', '--owner', 'ada'])).toEqual({ text: 'approve the PR', owner: 'Ada' });
  });

  it('requires one text and a known owner', () => {
    expect(() => parseBlockerAdd(team, ['x'])).toThrow(/usage/);
    expect(() => parseBlockerAdd(team, ['a', 'b', '--owner', 'Ada'])).toThrow(/usage/);
    expect(() => parseBlockerAdd(team, ['x', '--owner', 'ghost'])).toThrow(/no bot/);
    expect(() => parseBlockerAdd(team, ['a'.repeat(281), '--owner', 'Ada'])).toThrow(/280/);
  });

  it('matches an id by unambiguous prefix', () => {
    expect(matchBlocker([item], 'aaaa')).toBe(item.id);
    expect(() => matchBlocker([item], 'ffff')).toThrow(/no open/);
    expect(() => matchBlocker([item, { ...item, id: 'aaaabbbbdddd' }], 'aaaa')).toThrow(/ambiguous/);
    expect(() => matchBlocker([item], '')).toThrow(/usage/);
  });

  it('lists who asked, since when and what to do', () => {
    expect(formatBlockers([item], 3_600_000)).toEqual(['aaaabbbbcccc  Ada  1h00  approve']);
  });
});
