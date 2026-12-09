import { describe, expect, it } from 'vitest';
import { FISHING_STORAGE_KEY, emptyProgress, loadProgress, recordCatch, saveProgress } from './fishing-achievements';
import { FISH } from './fishing-logic';

function memory(initial: string | null = null) {
  const data = new Map<string, string>(initial === null ? [] : [[FISHING_STORAGE_KEY, initial]]);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
}

describe('fishing achievements', () => {
  it('unlocks each achievement once', () => {
    const first = recordCatch(emptyProgress(), 'lambari');
    expect(first.fresh.map((a) => a.id)).toEqual(['first']);
    expect(recordCatch(first.progress, 'lambari').fresh).toEqual([]);
    expect(recordCatch(first.progress, 'dourado').fresh.map((a) => a.id)).toEqual(['rare']);
    let p = emptyProgress();
    for (const f of FISH) p = recordCatch(p, f.id).progress;
    expect(p.unlocked).toEqual(['first', 'rare', 'all']);
  });

  it('round-trips and survives bad or missing storage', () => {
    const store = memory();
    const { progress } = recordCatch(emptyProgress(), 'bagre');
    saveProgress(progress, store);
    expect(loadProgress(store)).toEqual(progress);
    expect(loadProgress(memory('{oops'))).toEqual(emptyProgress());
    expect(loadProgress(memory('{"caught":{"x":2},"unlocked":["nope"]}'))).toEqual(emptyProgress());
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadProgress(broken)).toEqual(emptyProgress());
    expect(() => saveProgress(progress, broken)).not.toThrow();
  });
});
