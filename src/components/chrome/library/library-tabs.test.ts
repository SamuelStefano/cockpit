import { describe, expect, it } from 'vitest';
import { isLibraryRoute, libraryTabOf, libraryTabsFor } from './library-tabs';

describe('library tabs', () => {
  it('gives admin and root the three tabs and a student none', () => {
    for (const role of ['root', 'admin'] as const) expect(libraryTabsFor(role).map((t) => t.id)).toEqual(['skills', 'docs', 'mais']);
    expect(libraryTabsFor('student')).toEqual([]);
  });

  it('recognises every library route and nothing else', () => {
    for (const r of ['/biblioteca', '/biblioteca/docs', '/biblioteca/mais'] as const) expect(isLibraryRoute(r)).toBe(true);
    for (const r of ['/', '/equipe', '/configuracoes', '/configuracoes/conexoes'] as const) expect(isLibraryRoute(r)).toBe(false);
  });

  it('maps a route to its tab, Skills by default', () => {
    expect(libraryTabOf('/biblioteca')).toBe('skills');
    expect(libraryTabOf('/biblioteca/docs')).toBe('docs');
    expect(libraryTabOf('/biblioteca/mais')).toBe('mais');
  });
});
