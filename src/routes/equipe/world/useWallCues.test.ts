// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TeamWall, TeamWallEventKind } from '../../../../shared/team-wall';
import { useWallCues } from './useWallCues';
import { playAgentCue } from './village-audio';

vi.mock('./village-audio', () => ({ playAgentCue: vi.fn() }));

const wall = (...events: [number, TeamWallEventKind][]): TeamWall => ({ at: 0, items: [], events: events.map(([seq, kind]) => ({ seq, kind, agentId: 'a', at: 0 })) });
const mount = (live: boolean, first: TeamWall | null) => renderHook((p) => useWallCues(p.live, p.wall), { initialProps: { live, wall: first } });
const played = () => vi.mocked(playAgentCue).mock.calls.map((c) => c[0]);

describe('useWallCues', () => {
  beforeEach(() => vi.mocked(playAgentCue).mockClear());

  it('keeps the first answer silent, then plays only what is new', () => {
    const h = mount(true, null);
    h.rerender({ live: true, wall: wall([5, 'replied']) });
    expect(played()).toEqual([]);
    h.rerender({ live: true, wall: wall([5, 'replied'], [6, 'typed'], [7, 'typed'], [8, 'spoke']) });
    expect(played()).toEqual(['spoke', 'typed']);
  });

  it('starts over after polling stops, ignoring the answer already held', () => {
    const held = wall([1, 'typed']);
    const h = mount(false, held);
    h.rerender({ live: true, wall: held });
    h.rerender({ live: true, wall: wall([2, 'replied']) });
    expect(played()).toEqual([]);
    h.rerender({ live: false, wall: wall([2, 'replied']) });
    h.rerender({ live: true, wall: wall([9, 'spoke']) });
    expect(played()).toEqual([]);
    h.rerender({ live: true, wall: wall([9, 'spoke'], [10, 'replied']) });
    expect(played()).toEqual(['replied']);
  });
});
