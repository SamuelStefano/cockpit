// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { setFaviconBadge } from './favicon-badge';

describe('favicon badge', () => {
  it('draws the count and restores the original icon', () => {
    document.head.innerHTML = '<link rel="icon" type="image/svg+xml" href="/favicon.svg">';
    const link = document.querySelector('link')!;
    setFaviconBadge(12);
    expect(decodeURIComponent(link.getAttribute('href')!)).toContain('>9+<');
    setFaviconBadge(0);
    expect(link.getAttribute('href')).toBe('/favicon.svg');
  });
});
