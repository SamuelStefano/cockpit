// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar, type SidebarProps } from './Sidebar';
import { SIDEBAR_COLLAPSED_KEY } from './useSidebarCollapsed';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function setup(over: Partial<SidebarProps> = {}) {
  const props: SidebarProps = {
    route: '/', nav: vi.fn(), role: 'admin', onNew: vi.fn(), onPalette: vi.fn(), bitState: 'idle', conn: 'connected',
    account: {}, ...over,
  };
  render(<Sidebar {...props} />);
  return props;
}

describe('Sidebar', () => {
  it('starts expanded with new-chat and palette as icons in the header', () => {
    const p = setup();
    expect(screen.getByRole('complementary', { name: 'Navegação principal' }).className).toContain('w-75');
    fireEvent.click(screen.getByRole('button', { name: 'Nova conversa' }));
    expect(p.onNew).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher barra lateral' }));
    fireEvent.click(screen.getByRole('button', { name: /^Comandos \((⌘K|Ctrl\+K)\)$/ }));
    expect(p.onPalette).toHaveBeenCalledOnce();
  });

  it('collapses to the rail, hides the text and persists the choice', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher barra lateral' }));
    expect(screen.getByRole('complementary').className).toContain('w-14');
    expect(screen.getByRole('button', { name: 'Nova conversa' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.includes(SIDEBAR_COLLAPSED_KEY))!)!)).toBe(true);
  });

  it('on the rail puts Bit first, then the toggle, new chat and the chat tiles', () => {
    setup({ rail: <button aria-label="Chat X">X</button> });
    fireEvent.click(screen.getByRole('button', { name: 'Recolher barra lateral' }));
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    const at = (n: string) => names.indexOf(n);
    expect(at('Ir pro chat')).toBe(0);
    expect(at('Expandir barra lateral')).toBe(1);
    expect(at('Nova conversa')).toBeLessThan(at('Chat X'));
  });

  it('restores the collapsed state from storage', () => {
    cleanup();
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher barra lateral' }));
    cleanup();
    setup();
    expect(screen.getByRole('complementary').className).toContain('w-14');
  });

  it('lists the routes in the account menu in the fixed order and navigates', () => {
    const p = setup({ role: 'root' });
    expect(screen.queryByRole('navigation', { name: 'Rotas' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    const names = within(screen.getByRole('navigation', { name: 'Rotas' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Pull requests', 'Pontos', 'Graph']);
    fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
    expect(p.nav).toHaveBeenCalledWith('/graph');
    expect(screen.queryByRole('navigation', { name: 'Rotas' })).toBeNull();
  });

  it('puts the settings gear in the footer, next to the account', () => {
    const p = setup({ role: 'root' });
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(p.nav).toHaveBeenCalledWith('/configuracoes');
    expect(screen.queryByRole('button', { name: /^Uso do plano/ })).toBeNull();
  });

  it('keeps Canvas, Loja and Rotinas out of the account menu for every role', () => {
    for (const role of ['root', 'admin', 'student'] as const) {
      setup({ role });
      fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
      for (const name of ['Canvas', 'Loja', 'Rotinas']) expect(screen.queryByRole('button', { name })).toBeNull();
      expect(screen.getByRole('button', { name: 'Pull requests' })).toBeTruthy();
      cleanup();
    }
  });

  it('hides Pontos and Graph from an admin and a student', () => {
    for (const role of ['admin', 'student'] as const) {
      setup({ role });
      fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
      for (const name of ['Pontos', 'Graph']) expect(screen.queryByRole('button', { name })).toBeNull();
      cleanup();
    }
  });

  it('drops the header palette button in the phone drawer, where the list has its own', () => {
    setup({ drawer: { onClose: vi.fn() }, sessions: <div>lista</div> });
    expect(screen.queryByRole('button', { name: /^Comandos/ })).toBeNull();
  });

  it('keeps a student on Configurações only (no Equipe, Rotinas or Memória)', () => {
    setup({ role: 'student' });
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    expect(screen.queryByRole('button', { name: 'Equipe' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rotinas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Memória' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Skills' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Conexões' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeTruthy();
  });

  it('keeps the routes reachable from the account menu in the rail', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher barra lateral' }));
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    expect(screen.getByRole('button', { name: 'Pull requests' })).toBeTruthy();
  });

  it('marks the current route', () => {
    setup({ route: '/prs' });
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    expect(screen.getByRole('button', { name: 'Pull requests' }).getAttribute('aria-current')).toBe('page');
  });

  it('embeds the conversations list only while expanded', () => {
    setup({ sessions: <div>lista de conversas</div> });
    expect(screen.getByText('lista de conversas')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher barra lateral' }));
    expect(screen.queryByText('lista de conversas')).toBeNull();
  });

  it('drawer mode stays expanded, fills its container and the header button closes it', () => {
    const onClose = vi.fn();
    setup({ drawer: { onClose } });
    expect(screen.getByRole('complementary').className).toContain('w-full');
    expect(screen.getByRole('button', { name: 'Nova conversa' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Recolher barra lateral' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar menu' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
