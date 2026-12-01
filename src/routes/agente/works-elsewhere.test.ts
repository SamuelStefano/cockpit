import { describe, expect, it } from 'vitest';
import { worksElsewhere } from './works-elsewhere';

const source = { url: 'https://github.com/acme/agents' } as never;

describe('worksElsewhere', () => {
  it('is true for a full-profile agent, with or without a source repo', () => {
    expect(worksElsewhere({ profile: 'full' })).toBe(true);
    expect(worksElsewhere({ profile: 'full', source } as never)).toBe(true);
  });
  it('is false for a restricted agent, which runs inside its workspace even with a source repo', () => {
    expect(worksElsewhere({ profile: 'restricted' })).toBe(false);
    expect(worksElsewhere({ profile: 'restricted', source } as never)).toBe(false);
  });
});
