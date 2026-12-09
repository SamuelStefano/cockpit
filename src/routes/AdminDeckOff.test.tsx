// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AdminDeckOff } from './AdminDeckOff';

const base = { bootCommit: 'a', headCommit: 'a', inFlight: 0, restartArmed: false };
const power = { platform: 'wsl' as const, onCommand: 'wsl -- bash on' };
afterEach(cleanup);

describe('AdminDeckOff', () => {
  it('renders nothing on a box that cannot be switched off', () => {
    const { container } = render(<AdminDeckOff deck={base} onDeckOff={vi.fn()} />);
    expect(container.innerHTML).toBe('');
  });
  it('asks before turning off and shows how to turn back on', () => {
    const off = vi.fn();
    render(<AdminDeckOff deck={{ ...base, inFlight: 1, power }} onDeckOff={off} />);
    expect(screen.getByText(/autoMemoryReclaim=gradual/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Desligar o Deck nesta máquina/ }));
    expect(off).not.toHaveBeenCalled();
    expect(screen.getAllByText('wsl -- bash on')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Desligar mesmo assim' }));
    expect(off).toHaveBeenCalledWith(true);
  });
});
