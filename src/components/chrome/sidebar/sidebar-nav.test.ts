import { describe, it, expect } from 'vitest';
import { sidebarNav, canOpenSettings, isAgentsRoute } from './sidebar-nav';

describe('sidebarNav', () => {
  it('lists Pull requests, Pontos and Graph for root', () => {
    expect(sidebarNav('root').map((i) => i.label)).toEqual(['Pull requests', 'Pontos', 'Graph']);
  });

  it('lists only Pull requests for admin: Pontos and Graph stay root-only in the menu', () => {
    expect(sidebarNav('admin').map((i) => i.label)).toEqual(['Pull requests']);
  });

  it('lists Pull requests for a student too, and nothing else', () => {
    expect(sidebarNav('student').map((i) => i.label)).toEqual(['Pull requests']);
    expect(canOpenSettings('student')).toBe(true);
  });

  it('lights Agentes on both URL trees', () => {
    for (const r of ['/agentes', '/agentes/loja', '/equipe', '/equipe/mundo']) expect(isAgentsRoute(r)).toBe(true);
    expect(isAgentsRoute('/canvas')).toBe(false);
  });
});
