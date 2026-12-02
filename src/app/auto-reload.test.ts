// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { claimAutoReload, domHoldsWork, hasUnsent, reloadLoses } from './auto-reload';

const none = { drafts: {}, attachments: 0 };

describe('unsent work', () => {
  it('is empty with blank drafts only', () => {
    expect(hasUnsent({ ...none, drafts: { a: '  ' } })).toBe(false);
  });
  it('a saved draft holds the automatic reload but survives a manual one', () => {
    const w = { ...none, drafts: { 'f0e1': 'oi' } };
    expect(hasUnsent(w)).toBe(true);
    expect(reloadLoses(w)).toBe(false);
  });
  it.each([
    { ...none, drafts: { 'new-1': 'oi' } },
    { ...none, attachments: 1 },
  ])('would be lost by a reload: %o', (w) => {
    expect(reloadLoses(w)).toBe(true);
    expect(hasUnsent(w)).toBe(true);
  });
});

describe('domHoldsWork', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  it('ignores empty, read-only and checkbox fields', () => {
    document.body.innerHTML = '<textarea></textarea><input readonly value="x"><input type="checkbox" value="on">';
    expect(domHoldsWork()).toBe(false);
  });
  it.each(['<textarea>abc</textarea>', '<input value="abc">', '<div role="dialog"></div>', '<div contenteditable="true">abc</div>'])('holds on %s', (html) => {
    document.body.innerHTML = html;
    expect(domHoldsWork()).toBe(true);
  });
});

describe('claimAutoReload', () => {
  it('allows one reload per served entry', () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    expect(claimAutoReload('/assets/b.js', store)).toBe(true);
    expect(claimAutoReload('/assets/b.js', store)).toBe(false);
    expect(claimAutoReload('/assets/c.js', store)).toBe(true);
  });
});
