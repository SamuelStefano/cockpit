import { describe, expect, it } from 'vitest';
import { worksElsewhere } from './works-elsewhere';

const source = { url: 'https://github.com/acme/agents' } as never;

describe('worksElsewhere', () => {
  it('is true only for an admin viewing a full-profile agent, with or without a source repo', () => {
    expect(worksElsewhere({ profile: 'full' }, true)).toBe(true);
    expect(worksElsewhere({ profile: 'full', source } as never, true)).toBe(true);
  });
  it('is false for a non-admin viewer of a full-profile agent', () => {
    expect(worksElsewhere({ profile: 'full' }, false)).toBe(false);
    expect(worksElsewhere({ profile: 'full', source } as never, false)).toBe(false);
  });
  it('is false for a restricted agent, even for an admin and with a source repo', () => {
    expect(worksElsewhere({ profile: 'restricted' }, true)).toBe(false);
    expect(worksElsewhere({ profile: 'restricted', source } as never, true)).toBe(false);
  });
  it('is false without a profile', () => {
    expect(worksElsewhere({} as never, true)).toBe(false);
  });
});
