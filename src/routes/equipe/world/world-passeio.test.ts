import { describe, expect, it } from 'vitest';
import { parsePasseio, serializePasseio } from './world-passeio';

describe('passeio flag', () => {
  it('defaults to off', () => {
    expect(parsePasseio(null)).toBe(false);
    expect(parsePasseio(undefined)).toBe(false);
    expect(parsePasseio('')).toBe(false);
    expect(parsePasseio('0')).toBe(false);
    expect(parsePasseio('true')).toBe(false);
  });
  it('round-trips', () => {
    expect(parsePasseio(serializePasseio(true))).toBe(true);
    expect(parsePasseio(serializePasseio(false))).toBe(false);
  });
});
