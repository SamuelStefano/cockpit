import { beforeEach, describe, expect, it } from 'vitest';
import { _resetWallEvents, recordWallEvent, wallEvents, WALL_EVENT_CAP, WALL_EVENT_TTL_MS } from './wall-events';

describe('wall events', () => {
  beforeEach(() => _resetWallEvents());

  it('numbers grow even within one millisecond', () => {
    recordWallEvent('a', 'typed', 10);
    recordWallEvent('a', 'replied', 10);
    expect(wallEvents(10).map((e) => e.seq)).toEqual([10, 11]);
  });

  it('is bounded and expires', () => {
    for (let i = 0; i < WALL_EVENT_CAP + 5; i++) recordWallEvent('a', 'spoke', 1000);
    expect(wallEvents(1000)).toHaveLength(WALL_EVENT_CAP);
    expect(wallEvents(1001 + WALL_EVENT_TTL_MS)).toEqual([]);
  });
});
