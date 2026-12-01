import { describe, it, expect } from 'vitest';
import { navFor, navLabel, roleRedirect, studentRedirect } from './nav-routes';

describe('Skills and Docs left Configurações for the Biblioteca; Conexões stayed', () => {
  it('are no longer standalone menu entries', () => {
    for (const role of ['root', 'admin', 'student'] as const) {
      const labels = navFor(role).map((n) => n.label);
      for (const gone of ['Skills', 'Conexões', 'Docs']) expect(labels).not.toContain(gone);
    }
  });

  it('keeps Configurações in every menu', () => {
    for (const role of ['root', 'admin', 'student'] as const) expect(navFor(role).some((n) => n.to === '/configuracoes')).toBe(true);
  });

  it('sends a student who opens Conexões back to the home chat, never an admin', () => {
    for (const r of ['/configuracoes/conexoes'] as const) {
      expect(roleRedirect('student', r)).toBe('/');
      expect(roleRedirect('admin', r)).toBeNull();
      expect(roleRedirect('root', r)).toBeNull();
    }
    expect(roleRedirect('student', '/canvas')).toBe('/');
    expect(roleRedirect('student', '/canvas')).toBe('/');
  });
});

describe('navLabel', () => {
  it('resolves exact and nested routes from the one table', async () => {
    const { navLabel } = await import('./nav-routes');
    expect(navLabel('/pontos')).toBe('Pontos');
    expect(navLabel('/equipe/memoria')).toBe('Memória');
    expect(navLabel('/configuracoes/uso')).toBe('Configurações');
  });
});

describe('lean menu', () => {
  it('gives a student Chat, Pull requests, Agentes and Configurações only', () => {
    expect(navFor('student').map((n) => n.to)).toEqual(['/', '/prs', '/agentes', '/configuracoes']);
  });

  it('opens Pull requests to every role and keeps Pontos for root', () => {
    for (const role of ['root', 'admin', 'student'] as const) expect(navFor(role).some((n) => n.to === '/prs')).toBe(true);
    expect(navFor('root').some((n) => n.to === '/pontos')).toBe(true);
    for (const role of ['admin', 'student'] as const) expect(navFor(role).some((n) => n.to === '/pontos')).toBe(false);
  });

  it('keeps an admin on /graph by URL while the menu lists it for root only', () => {
    expect(roleRedirect('admin', '/graph')).toBeNull();
    expect(roleRedirect('root', '/graph')).toBeNull();
    expect(navFor('admin').some((n) => n.to === '/graph')).toBe(true);
  });

  it('keeps a student on /prs and moves an admin off /pontos', () => {
    expect(roleRedirect('student', '/prs')).toBeNull();
    expect(roleRedirect('admin', '/pontos')).toBe('/');
  });

  it('renames the folded team routes for page titles', () => {
    expect(navLabel('/agentes')).toBe('Agentes');
    expect(navLabel('/equipe')).toBe('Pedidos');
    expect(navLabel('/equipe/mundo')).toBe('Vila');
  });
});

describe('Loja (agent Store)', () => {
  it('is in the admin and root menus only, pointing at /agentes/loja', () => {
    for (const role of ['root', 'admin'] as const) expect(navFor(role).find((n) => n.label === 'Loja')?.to).toBe('/agentes/loja');
    expect(navFor('student').some((n) => n.to === '/agentes/loja')).toBe(false);
  });

  it('keeps a student off the Store URL', () => {
    expect(roleRedirect('student', '/agentes/loja')).toBe('/');
  });
});

describe('Biblioteca', () => {
  it('is in the admin and root menus, never the student one', () => {
    for (const role of ['root', 'admin'] as const) expect(navFor(role).find((n) => n.label === 'Biblioteca')?.to).toBe('/biblioteca');
    expect(navFor('student').some((n) => n.to === '/biblioteca')).toBe(false);
    for (const role of ['root', 'admin', 'student'] as const) expect(navFor(role).some((n) => n.label === 'Explorar')).toBe(false);
  });

  it('keeps a student off every library URL, by default-deny', () => {
    for (const r of ['/biblioteca', '/biblioteca/docs', '/biblioteca/mais'] as const) {
      expect(roleRedirect('student', r)).toBe('/');
      expect(studentRedirect(r)).toBe('/');
      expect(roleRedirect('admin', r)).toBeNull();
      expect(roleRedirect('root', r)).toBeNull();
    }
  });

  it('leaves the sidebar alone and titles every tab Biblioteca', async () => {
    const { sidebarNav } = await import('./sidebar/sidebar-nav');
    expect(sidebarNav('root').some((n) => n.to === '/biblioteca')).toBe(false);
    for (const r of ['/biblioteca', '/biblioteca/docs', '/biblioteca/mais'] as const) expect(navLabel(r)).toBe('Biblioteca');
  });
});
