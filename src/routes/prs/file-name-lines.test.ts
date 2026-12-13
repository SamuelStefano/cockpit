import { describe, expect, it } from 'vitest';
import { fileNameLines } from './file-name-lines';

const LONG = 'PaymentMethodInstallmentSelectorWithVeryLongDescriptiveNameAndFallbackStates.integration.test.tsx';

describe('fileNameLines', () => {
  it('keeps a name that fits on one line', () => {
    expect(fileNameLines('a.ts', 20)).toEqual(['a.ts']);
  });

  it('wraps at separators and case changes only', () => {
    expect(fileNameLines('user_profile-CardHTMLView.tsx', 18)).toEqual(['user_profile-Card', 'HTMLView.tsx']);
  });

  it('elides the middle on a word boundary and keeps the ending', () => {
    const lines = fileNameLines(LONG, 40);
    expect(lines).toEqual(['PaymentMethodInstallmentSelectorWithVery', '…AndFallbackStates.integration.test.tsx']);
  });

  it('never exceeds two lines of the given width', () => {
    for (let max = 8; max < 100; max++) {
      const lines = fileNameLines(LONG, max);
      expect(lines.length).toBeLessThanOrEqual(2);
      expect(lines.every((l) => l.length <= max)).toBe(true);
    }
  });

  it('cuts inside a word only when the word alone is wider than the line', () => {
    expect(fileNameLines('abcdefghijklmnopqrstuvwxyz', 10)).toEqual(['abcdefghi…', '…rstuvwxyz']);
  });
});
