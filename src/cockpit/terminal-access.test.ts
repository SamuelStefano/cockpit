import { describe, expect, it } from 'vitest';
import { canUseTerminal } from './terminal-access';

describe('canUseTerminal', () => {
  it('follows the box answer when there is one', () => {
    expect(canUseTerminal({ role: 'fellow', canBypass: false, canTerminal: true })).toBe(true);
    expect(canUseTerminal({ role: 'root', canBypass: false, canTerminal: false })).toBe(false);
  });

  it('falls back to the account role for an older box', () => {
    expect(canUseTerminal({ role: 'admin', canBypass: false })).toBe(true);
    expect(canUseTerminal({ role: 'fellow', canBypass: false })).toBe(false);
    expect(canUseTerminal(null)).toBe(false);
  });
});
