import { describe, expect, it } from 'vitest';
import { taskPrRefs, taskPrState } from './planner-prs';

const t = (description: string, o: { tag?: string; links?: { url: string }[] } = {}) => ({ title: 't', description, links: [], ...o });
const deck = (n: number) => `samuelstefano/cockpit#${n}`;

describe('taskPrRefs', () => {
  it('reads links, urls in text and short forms, deduped', () => {
    expect(taskPrRefs(t('PR cockpit#1261 aberta, sem merge; acme/api#12 e https://github.com/a/b/pull/3/files.', {
      links: [{ url: 'https://github.com/SamuelStefano/cockpit/pull/1261' }],
    }))).toEqual([deck(1261), 'a/b#3', 'acme/api#12']);
  });

  it('takes the bare "PR #n" only on deck tasks', () => {
    const text = 'Código na PR #1270 (...), aberta e testada';
    expect(taskPrRefs(t(text, { tag: 'Deck' }))).toEqual([deck(1270)]);
    expect(taskPrRefs(t(text, { tag: 'DFL' }))).toEqual([]);
  });

  it('ignores unknown bare repos, issues urls and injection-shaped text', () => {
    expect(taskPrRefs(t('foo#1 #2 https://github.com/a/b/issues/3 https://x.com/a/b#4 a/..#5 -f/x#6'))).toEqual([]);
  });
});

describe('taskPrState', () => {
  const two = t('a/b#1 a/b#2');
  it('claims merged only when every ref is known merged', () => {
    expect(taskPrState(two, { 'a/b#1': 'merged', 'a/b#2': 'merged' })).toBe('merged');
    expect(taskPrState(two, { 'a/b#1': 'merged' })).toBeNull();
    expect(taskPrState(two, { 'a/b#1': 'merged', 'a/b#2': 'open' })).toBe('open');
    expect(taskPrState(two, { 'a/b#1': 'merged', 'a/b#2': 'closed' })).toBe('closed');
  });
});
