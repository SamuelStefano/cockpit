import { describe, expect, it } from 'vitest';
import { cuesToPlay, diffBySeq, type SeqEvent } from './agent-cues';

const ev = (seq: number, kind: SeqEvent['kind'] = 'typed'): SeqEvent => ({ seq, kind });

describe('diffBySeq', () => {
  it('takes the first answer as the baseline', () => {
    expect(diffBySeq(null, [ev(4), ev(7)])).toEqual({ seen: 7, fresh: [] });
    expect(diffBySeq(null, [])).toEqual({ seen: 0, fresh: [] });
  });
  it('returns only events above the highest seen, in order', () => {
    expect(diffBySeq(7, [ev(9), ev(7), ev(8)])).toEqual({ seen: 9, fresh: [ev(8), ev(9)] });
    expect(diffBySeq(9, [ev(3)])).toEqual({ seen: 9, fresh: [] });
  });
  it('plays each kind once per burst', () => {
    expect(cuesToPlay([ev(1), ev(2), ev(3, 'replied')])).toEqual(['replied', 'typed']);
  });
});
