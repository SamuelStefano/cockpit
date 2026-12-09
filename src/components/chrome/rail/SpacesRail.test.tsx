// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TeamBot } from '../../../../shared/protocol';
import type { BotView } from '../../../routes/equipe/team-view';
import { SpacesRail, type SpacesRailProps } from './SpacesRail';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function view(id: string, over: Partial<BotView> = {}, bot: Partial<TeamBot> = {}): BotView {
  const b = { id, name: `Bot ${id}`, label: '', instructions: '', mascot: { shape: 'blob', color: '#fff' }, profile: 'full', createdAt: 0, updatedAt: 0, ...bot } as TeamBot;
  return { bot: b, key: id, preview: '', unread: false, state: 'idle', ...over };
}

function setup(over: Partial<SpacesRailProps> = {}) {
  const props: SpacesRailProps = {
    bitState: 'idle', views: [view('a'), view('b')], selectedAgentId: null, onAll: vi.fn(), onAgent: vi.fn(), onAddBox: vi.fn(),
    collapsed: false, onExpand: vi.fn(), onNew: vi.fn(), chatSessions: [], activeChatId: '', onSelectChat: vi.fn(),
    role: 'root', route: '/', nav: vi.fn(), pendingCount: 0, onPalette: vi.fn(), account: {}, conn: 'connected', ...over,
  };
  render(<SpacesRail {...props} />);
  return props;
}

describe('SpacesRail', () => {
  it('puts Bit, every conversation and the agents on top', () => {
    const p = setup();
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names.slice(0, 4)).toEqual(['Ir pro chat', 'Todas as conversas', 'Bot a', 'Bot b']);
    fireEvent.click(screen.getByRole('button', { name: 'Bot b' }));
    expect(p.onAgent).toHaveBeenCalledWith('b');
    fireEvent.click(screen.getByRole('button', { name: 'Todas as conversas' }));
    expect(p.onAll).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Ir pro chat' }));
    expect(p.nav).toHaveBeenCalledWith('/');
  });

  it('marks the open space', () => {
    setup({ selectedAgentId: 'b' });
    expect(screen.getByRole('button', { name: 'Bot b' }).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('button', { name: 'Todas as conversas' }).getAttribute('aria-current')).toBeNull();
  });

  it('shows seven agents and lists all of them by department behind +N', () => {
    const views = Array.from({ length: 9 }, (_, i) => view(`b${i}`, { endedAt: i }, i === 0 ? { department: 'engineering' } : {}));
    const p = setup({ views });
    fireEvent.click(screen.getByRole('button', { name: 'Mais 2 agentes' }));
    const pop = screen.getByRole('dialog', { name: 'Todos os agentes' });
    expect(within(pop).getByRole('region', { name: 'Engenharia' })).toBeTruthy();
    expect(within(pop).getByRole('region', { name: 'Sem setor' })).toBeTruthy();
    expect(within(pop).getAllByRole('button')).toHaveLength(9);
    fireEvent.click(within(pop).getByRole('button', { name: 'Bot b0' }));
    expect(p.onAgent).toHaveBeenCalledWith('b0');
  });

  it('offers a new agent only when the caller allows it', () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Novo agente' })).toBeNull();
    cleanup();
    const p = setup({ onNewAgent: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Novo agente' }));
    expect(p.onNewAgent).toHaveBeenCalledOnce();
  });

  it('routes the bottom buttons and counts pending agents on Agentes', () => {
    const p = setup({ pendingCount: 2 });
    fireEvent.click(screen.getByRole('button', { name: 'Agentes' }));
    expect(p.nav).toHaveBeenCalledWith('/agentes');
    expect(screen.getByLabelText('2 pendentes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Biblioteca' }));
    expect(p.nav).toHaveBeenCalledWith('/biblioteca');
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(p.nav).toHaveBeenCalledWith('/configuracoes');
    for (const name of ['Trabalho', 'Equipe', 'Explorar']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Comandos/ })).toBeNull();
  });

  it('marks Agentes active on /agentes and on every /equipe route but the Vila', () => {
    for (const route of ['/agentes', '/agentes/loja', '/equipe', '/equipe/rotinas'] as const) {
      setup({ route });
      expect(screen.getByRole('button', { name: 'Agentes' }).getAttribute('aria-current')).toBe('page');
      cleanup();
    }
    setup({ route: '/canvas' });
    expect(screen.getByRole('button', { name: 'Agentes' }).getAttribute('aria-current')).toBeNull();
  });

  it('puts Vila above Agentes, opens /equipe/mundo and lights only on that route', () => {
    const p = setup();
    const labels = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(labels.indexOf('Vila')).toBeGreaterThan(-1);
    expect(labels.indexOf('Vila')).toBeLessThan(labels.indexOf('Agentes'));
    fireEvent.click(screen.getByRole('button', { name: 'Vila' }));
    expect(p.nav).toHaveBeenCalledWith('/equipe/mundo');
    cleanup();
    setup({ route: '/equipe/mundo' });
    expect(screen.getByRole('button', { name: 'Vila' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Agentes' }).getAttribute('aria-current')).toBeNull();
    cleanup();
    setup({ route: '/agentes' });
    expect(screen.getByRole('button', { name: 'Vila' }).getAttribute('aria-current')).toBeNull();
  });

  it('never shows the Vila to a student', () => {
    setup({ role: 'student' });
    expect(screen.queryByRole('button', { name: 'Vila' })).toBeNull();
  });

  it('keeps every account-menu route in the profile menu', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    const names = within(screen.getByRole('navigation', { name: 'Rotas' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Pull requests', 'Pontos', 'Graph']);
  });

  it('never shows a student a route they cannot open', () => {
    setup({ role: 'student' });
    for (const name of ['Trabalho', 'Equipe', 'Explorar', 'Biblioteca']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.getByRole('button', { name: 'Agentes' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Trabalho' })).toBeNull();
  });

  it('carries expand, new chat and the running chats while the side is collapsed', () => {
    const chat = { id: 's1', title: 'Rodando', relative: 'agora', snippet: '', mtime: 1, hasTerminal: false, active: false };
    const p = setup({ collapsed: true, chatSessions: [chat], chatRunning: new Set(['s1']) });
    fireEvent.click(screen.getByRole('button', { name: 'Expandir barra lateral' }));
    expect(p.onExpand).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Nova conversa' }));
    expect(p.onNew).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /^Comandos/ }));
    expect(p.onPalette).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Rodando' }));
    expect(p.onSelectChat).toHaveBeenCalledWith('s1');
  });

  it('keeps expand and new chat above the scrolling list, however many agents there are', () => {
    setup({ collapsed: true, onNewAgent: vi.fn(), views: Array.from({ length: 20 }, (_, i) => view(`b${i}`)) });
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names.slice(0, 5)).toEqual(['Ir pro chat', 'Expandir barra lateral', 'Nova conversa', expect.stringMatching(/^Comandos/), 'Todas as conversas']);
    const list = screen.getByRole('button', { name: 'Todas as conversas' }).closest('.overflow-y-auto')!;
    expect(list).toBeTruthy();
    for (const name of ['Expandir barra lateral', 'Nova conversa']) expect(list.contains(screen.getByRole('button', { name }))).toBe(false);
  });

  it('hides the collapsed-only controls while the side is open', () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Expandir barra lateral' })).toBeNull();
  });
});
