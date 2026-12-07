// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileTabBar, tabsFor } from './MobileTabBar';

afterEach(cleanup);

const props = { onNavigate: vi.fn(), onConversations: vi.fn(), onMore: vi.fn() };

describe('MobileTabBar', () => {
  it('shows Chats, Agentes, Ajustes and Mais to every role', () => {
    for (const role of ['root', 'admin', 'student'] as const) expect(tabsFor(role).map((t) => t.id)).toEqual(['chats', 'agentes', 'ajustes', 'mais']);
  });
  it('has no Trabalho, Explorar or Equipe tab', () => {
    render(<MobileTabBar role="root" route="/" {...props} />);
    for (const name of ['Trabalho', 'Explorar', 'Equipe']) expect(screen.queryByRole('button', { name })).toBeNull();
  });
  it('navigates, opens the list and opens "Mais"', () => {
    const onNavigate = vi.fn(); const onConversations = vi.fn(); const onMore = vi.fn();
    render(<MobileTabBar role="root" route="/agentes" onNavigate={onNavigate} onConversations={onConversations} onMore={onMore} />);
    expect(screen.getByRole('button', { name: 'Agentes' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
    expect(onNavigate).toHaveBeenCalledWith('/configuracoes');
    fireEvent.click(screen.getByRole('button', { name: 'Agentes' }));
    expect(onNavigate).toHaveBeenCalledWith('/agentes');
    fireEvent.click(screen.getByRole('button', { name: 'Chats' }));
    expect(onConversations).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Mais' }));
    expect(onMore).toHaveBeenCalledOnce();
  });
  it('marks Agentes active on every /equipe route and on the Store', () => {
    for (const route of ['/equipe', '/equipe/rotinas', '/equipe/mundo', '/agentes/loja'] as const) {
      render(<MobileTabBar role="admin" route={route} {...props} />);
      expect(screen.getByRole('button', { name: 'Agentes' }).getAttribute('aria-current')).toBe('page');
      cleanup();
    }
  });
  it('marks Ajustes active under /configuracoes', () => {
    render(<MobileTabBar role="student" route="/configuracoes/maquinas" {...props} />);
    expect(screen.getByRole('button', { name: 'Ajustes' }).getAttribute('aria-current')).toBe('page');
  });
  it('carries the pending requests count on Agentes', () => {
    render(<MobileTabBar role="admin" route="/" pending={3} {...props} />);
    expect(screen.getByRole('button', { name: /Agentes/ }).textContent).toContain('3');
  });
});
