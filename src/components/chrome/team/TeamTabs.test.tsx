// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TeamTabs } from './TeamTabs';

beforeEach(() => history.replaceState(null, '', '/equipe'));
afterEach(cleanup);

describe('TeamTabs', () => {
  it('lists the tabs of the role and marks the active one', () => {
    render(<TeamTabs role="admin" active="rotinas" />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Agentes', 'Pedidos', 'Rotinas', 'Memória', 'Loja', 'Vila', 'Conversas']);
    expect(screen.getByRole('tab', { name: /Rotinas/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('renders nothing for a student: Agentes is their only tab', () => {
    const { container } = render(<TeamTabs role="student" active="agentes" />);
    expect(container.innerHTML).toBe('');
  });

  it('marks Agentes on /agentes, Loja on the Store and Vila on the world', () => {
    for (const [id, name] of [['agentes', /Agentes/], ['loja', /Loja/], ['mundo', /Vila/]] as const) {
      render(<TeamTabs role="root" active={id} />);
      expect(screen.getByRole('tab', { name }).getAttribute('aria-selected')).toBe('true');
      cleanup();
    }
  });

  it('has no Reuniões or Executor tab', () => {
    render(<TeamTabs role="admin" active="agentes" />);
    expect(screen.queryByRole('tab', { name: /Reuniões|Executor/ })).toBeNull();
  });

  it('filters by the allow list', () => {
    render(<TeamTabs role="admin" active="rotinas" allow={['agentes', 'pedidos', 'rotinas']} />);
    expect(screen.queryByRole('tab', { name: /Memória/ })).toBeNull();
  });

  it('shows the pending count on Pedidos', () => {
    render(<TeamTabs role="admin" active="pedidos" counts={{ pedidos: 3 }} />);
    expect(screen.getByRole('tab', { name: /Pedidos/ }).textContent).toContain('3');
  });

  it('navigates to the route of a tab', () => {
    render(<TeamTabs role="admin" active="pedidos" />);
    fireEvent.click(screen.getByRole('tab', { name: /Vila/ }));
    expect(location.pathname).toBe('/equipe/mundo');
    fireEvent.click(screen.getByRole('tab', { name: /Loja/ }));
    expect(location.pathname).toBe('/agentes/loja');
  });

  it('renders the actions slot', () => {
    render(<TeamTabs role="admin" active="rotinas" actions={<button>Nova rotina</button>} />);
    expect(screen.getByText('Nova rotina')).toBeTruthy();
  });

  it('wraps the actions below the tabs on phone', () => {
    const { container } = render(<TeamTabs role="admin" active="pedidos" actions={<button>Modo gravação</button>} />);
    const row = container.firstElementChild!;
    expect(row.className).toContain('max-lg:flex-wrap');
    expect(screen.getByRole('tablist').parentElement!.className).toContain('max-lg:basis-full');
    expect(screen.getByText('Modo gravação').parentElement!.className).toContain('max-lg:w-full');
    expect(screen.getAllByRole('tab')).toHaveLength(7);
  });
});
