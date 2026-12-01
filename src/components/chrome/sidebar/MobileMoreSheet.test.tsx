// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileMoreSheet } from './MobileMoreSheet';

afterEach(cleanup);

const base = { route: '/agentes' as const, conn: 'connected' as const, account: {}, onNavigate: vi.fn(), onClose: vi.fn() };

const menu = () => within(screen.getByRole('navigation', { name: 'Rotas' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'));

describe('MobileMoreSheet', () => {
  it('holds the account menu only: no Equipe, Explorar, Buscar or Configurações rows', () => {
    render(<MobileMoreSheet {...base} role="admin" />);
    for (const name of ['Equipe', 'Explorar', 'Biblioteca', 'Buscar', 'Configurações']) expect(screen.queryByRole('button', { name })).toBeNull();
  });
  it('lists each role its own account-menu routes', () => {
    for (const [role, names] of [['root', ['Pull requests', 'Pontos', 'Graph']], ['admin', ['Pull requests']], ['student', ['Pull requests']]] as const) {
      render(<MobileMoreSheet {...base} role={role} />);
      fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
      expect(menu()).toEqual(names);
      cleanup();
    }
  });
  it('navigates and closes', () => {
    const onNavigate = vi.fn(); const onClose = vi.fn();
    render(<MobileMoreSheet {...base} role="root" onNavigate={onNavigate} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pull requests' }));
    expect(onNavigate).toHaveBeenCalledWith('/prs');
    expect(onClose).toHaveBeenCalled();
  });
});
