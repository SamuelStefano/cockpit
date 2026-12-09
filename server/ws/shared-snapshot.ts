// Every open tab polls the same role-free payload: one computation answers every
// pull inside the window, and pulls that land while it runs await the same promise.
// A pull is always answered; at worst with a snapshot `ttlMs` old.
export interface SharedSnapshot<T> {
  get: () => Promise<T>;
  invalidate: () => void;
}

export function sharedSnapshot<T>(compute: () => Promise<T>, ttlMs: number, key: () => unknown = () => null, clock: () => number = Date.now): SharedSnapshot<T> {
  let entry: { key: unknown; at: number; value: Promise<T>; settled: boolean } | null = null;
  return {
    get: () => {
      const k = key();
      const now = clock();
      if (entry && entry.key === k && (!entry.settled || now - entry.at < ttlMs)) return entry.value;
      const e = { key: k, at: now, value: compute(), settled: false };
      entry = e;
      e.value.then(
        () => { e.settled = true; e.at = clock(); },
        () => { if (entry === e) entry = null; },
      );
      return e.value;
    },
    invalidate: () => { entry = null; },
  };
}
