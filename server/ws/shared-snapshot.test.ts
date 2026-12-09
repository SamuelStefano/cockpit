import { describe, expect, it, vi } from 'vitest';
import { sharedSnapshot } from './shared-snapshot';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('sharedSnapshot', () => {
  it('shares one computation between concurrent pulls', async () => {
    let release!: (v: number) => void;
    const compute = vi.fn(() => new Promise<number>((r) => { release = r; }));
    const s = sharedSnapshot(compute, 1000, () => null, () => 0);
    const a = s.get();
    const b = s.get();
    release(7);
    expect(await Promise.all([a, b])).toEqual([7, 7]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('answers from the cache inside the window and recomputes after it', async () => {
    let now = 0;
    let n = 0;
    const s = sharedSnapshot(async () => ++n, 1000, () => null, () => now);
    expect(await s.get()).toBe(1);
    await flush();
    now = 999;
    expect(await s.get()).toBe(1);
    now = 1000;
    expect(await s.get()).toBe(2);
  });

  it('recomputes at once when the key changes or after invalidate', async () => {
    let key = 1;
    let n = 0;
    const s = sharedSnapshot(async () => ++n, 60_000, () => key, () => 0);
    expect(await s.get()).toBe(1);
    await flush();
    key = 2;
    expect(await s.get()).toBe(2);
    await flush();
    s.invalidate();
    expect(await s.get()).toBe(3);
  });

  it('does not keep a failed computation', async () => {
    let fail = true;
    const s = sharedSnapshot(async () => { if (fail) throw new Error('x'); return 1; }, 60_000, () => null, () => 0);
    await expect(s.get()).rejects.toThrow('x');
    await flush();
    fail = false;
    expect(await s.get()).toBe(1);
  });
});
