import { describe, expect, it } from 'vitest';
import { parseMachineAction } from './deckctl.mts';

describe('deckctl machine', () => {
  it('accepts only the three actions', () => {
    expect(parseMachineAction('off')).toBe('off');
    expect(() => parseMachineAction('shutdown')).toThrow();
    expect(() => parseMachineAction(undefined)).toThrow();
  });
});
