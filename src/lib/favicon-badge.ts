const originals = new Map<HTMLLinkElement, { href: string; type: string }>();

export function faviconBadgeHref(count: number): string {
  const label = count > 9 ? '9+' : String(count);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#f97316"/><text x="16" y="23" font-family="sans-serif" font-size="19" font-weight="700" text-anchor="middle" fill="#fff">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function setFaviconBadge(count: number): void {
  if (typeof document === 'undefined') return;
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')) {
    const saved = originals.get(link) ?? { href: link.getAttribute('href') ?? '', type: link.getAttribute('type') ?? '' };
    originals.set(link, saved);
    link.setAttribute('href', count > 0 ? faviconBadgeHref(count) : saved.href);
    link.setAttribute('type', count > 0 ? 'image/svg+xml' : saved.type);
  }
}
