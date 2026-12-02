// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileDrawerShortcuts } from './MobileDrawerShortcuts';

afterEach(cleanup);

const view = (id: string, state = 'idle') => ({ bot: { id, name: id, mascot: 'bit' }, state }) as never;

describe('MobileDrawerShortcuts', () => {
  it('shows Vila above Agentes with the pending count, Biblioteca and Ajustes to an admin, nothing else', () => {
    render(<MobileDrawerShortcuts role="admin" views={[view('a', 'waiting'), view('b')]} onNavigate={vi.fn()} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Vila', '1Agentes', 'Biblioteca', 'Ajustes']);
  });

  it('navigates on tap', () => {
    const onNavigate = vi.fn();
    render(<MobileDrawerShortcuts role="admin" views={[]} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vila' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agentes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
    expect(onNavigate.mock.calls).toEqual([['/equipe/mundo'], ['/agentes'], ['/configuracoes']]);
  });

  it('gives a student the same two shortcuts', () => {
    render(<MobileDrawerShortcuts role="student" views={[]} onNavigate={vi.fn()} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Agentes', 'Ajustes']);
    for (const name of ['Equipe', 'Trabalho', 'Explorar', 'Biblioteca']) expect(screen.queryByRole('button', { name })).toBeNull();
  });
});
