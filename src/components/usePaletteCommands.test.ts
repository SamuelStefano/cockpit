// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { savePref } from '../lib/persist';
import { GAME_ENABLED_KEY } from '../lib/prefs';
import { renderHook } from '@testing-library/react';
import { usePaletteCommands } from './usePaletteCommands';
import { navFor, type NavRole } from './chrome/nav-routes';

const noop = () => {};
const base = {
  onClose: noop, nav: noop, onNew: noop, mode: 'auto' as const, setMode: noop, sessions: [], onSelectSession: noop,
  running: new Set<string>(), onStop: noop, onFocusComposer: noop, onShowHelp: noop,
};
const navIds = (role: NavRole) => renderHook(() => usePaletteCommands({ ...base, role })).result.current.filter((c) => c.group === 'Navegar').map((c) => c.id);

describe('usePaletteCommands navigation', () => {
  it('offers every route the header offers', () => {
    expect(navIds('student')).toHaveLength(navFor('student').length);
    expect(navIds('student')).toEqual(['go-chat', 'go-prs', 'go-agentes', 'go-configuracoes']);
    expect(navIds('root')).toEqual(expect.arrayContaining(['go-chat', 'go-pontos', 'go-equipe/rotinas', 'go-equipe/memoria']));
  });

  it('adds the admin-only routes only for admins', () => {
    expect(navIds('student')).not.toContain('go-canvas');
    expect(navIds('admin')).toEqual(expect.arrayContaining(['go-canvas', 'go-graph', 'go-conexoes']));
  });

  it('keeps Skills, Docs and Conexões reachable by the palette, Skills and Docs pointing into the Biblioteca', () => {
    for (const r of ['root', 'admin'] as const) expect(navIds(r)).toEqual(expect.arrayContaining(['go-skills', 'go-conexoes', 'go-docs']));
    for (const id of ['go-skills', 'go-conexoes', 'go-docs', 'go-biblioteca-mais']) expect(navIds('student')).not.toContain(id);
    const nav = vi.fn();
    const cmds = renderHook(() => usePaletteCommands({ ...base, nav, role: 'admin' })).result.current;
    for (const id of ['go-conexoes', 'go-skills', 'go-docs', 'go-biblioteca-mais']) cmds.find((c) => c.id === id)?.run();
    expect(nav.mock.calls.map((c) => c[0])).toEqual(['/configuracoes/conexoes', '/biblioteca', '/biblioteca/docs', '/biblioteca/mais']);
  });

  it('lists no navigation entry twice, by id, label or target', () => {
    for (const r of ['root', 'admin', 'student'] as const) {
      const nav = vi.fn();
      const cmds = renderHook(() => usePaletteCommands({ ...base, nav, role: r })).result.current.filter((c) => c.group === 'Navegar');
      cmds.forEach((c) => c.run());
      for (const list of [cmds.map((c) => c.id), cmds.map((c) => c.label), nav.mock.calls.map((c) => c[0])]) expect(new Set(list).size).toBe(list.length);
    }
  });

  it('offers pontos to root only', () => {
    expect(navIds('root')).toContain('go-pontos');
    expect(navIds('admin')).not.toContain('go-pontos');
    expect(navIds('student')).not.toContain('go-pontos');
  });

  it('never offers the retired screens', () => {
    for (const r of ['root', 'admin', 'student'] as const) {
      for (const gone of ['go-notas', 'go-play', 'go-harness', 'go-admin']) expect(navIds(r)).not.toContain(gone);
    }
  });
});

describe('usePaletteCommands prompt link', () => {
  const ids = (draft?: string) => renderHook(() => usePaletteCommands({ ...base, draft })).result.current.map((c) => c.id);
  it('offers the copy command only with a non-empty draft', () => {
    expect(ids('')).not.toContain('copy-prompt-link');
    expect(ids('   ')).not.toContain('copy-prompt-link');
    expect(ids('olá')).toContain('copy-prompt-link');
  });
});

describe('usePaletteCommands lean menu', () => {
  it('hides Explorar and Base from the palette but keeps Canvas and Vila', () => {
    for (const r of ['root', 'admin'] as const) {
      expect(navIds(r)).not.toContain('go-explorar');
      expect(navIds(r)).not.toContain('go-base');
      expect(navIds(r)).toEqual(expect.arrayContaining(['go-canvas', 'go-equipe/mundo']));
    }
  });

  it('lists no Arcade command', () => {
    const ids = renderHook(() => usePaletteCommands({ ...base, role: 'root' })).result.current.map((c) => c.id);
    expect(ids).not.toContain('arcade');
  });
});

describe('usePaletteCommands arcade', () => {
  const cmds = (query?: string) => renderHook(() => usePaletteCommands({ ...base, query })).result.current.map((c) => c.id);
  beforeEach(() => localStorage.clear());
  it('shows the sandwich command only on the exact phrase', () => {
    expect(cmds()).not.toContain('sudo-sandwich');
    expect(cmds('sudo')).not.toContain('sudo-sandwich');
    expect(cmds('Sudo make me a sandwich ')).toContain('sudo-sandwich');
  });
  it('lists the hidden codes only on the exact word', () => {
    for (const e of ['iddqd', 'matrix', 'konami']) {
      expect(cmds()).not.toContain(`egg-${e}`);
      expect(cmds(e.slice(0, 3))).not.toContain(`egg-${e}`);
      expect(cmds(` ${e.toUpperCase()} `)).toContain(`egg-${e}`);
    }
  });
  it('hides all of it when the game is off', () => {
    savePref(GAME_ENABLED_KEY, false);
    expect(cmds('sudo make me a sandwich')).not.toContain('sudo-sandwich');
    expect(cmds('matrix')).not.toContain('egg-matrix');
  });
});
