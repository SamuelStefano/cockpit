// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DeployWaitLine } from './DeployWaitLine';
import { deployWaitSummary, waitedLabel } from './useDeployWaitLine';

afterEach(cleanup);

const sessions = [{ id: 's1', title: 'Corrigir fila' }];

describe('deploy wait line', () => {
  it('formats the time waited', () => {
    expect(waitedLabel(undefined, 0)).toBeNull();
    expect(waitedLabel(1, 1 + 42 * 60_000)).toBe('há 42 min');
    expect(waitedLabel(1, 1 + 125 * 60_000)).toBe('há 2 h 05 min');
  });

  it('says it is waiting, for how long and on how many turns', () => {
    const wait = { commit: 'abc12345', subject: 'feat: nova', since: 1, turns: [{ sessionId: 's1' }, { sessionId: 's2' }] };
    expect(deployWaitSummary(wait, 1 + 42 * 60_000)).toBe('Deploy esperando há 42 min · 2 turnos abertos');
  });

  it('asks on mount and shows nothing when nothing waits', () => {
    const get = vi.fn();
    const { container } = render(<DeployWaitLine view={{ wait: null, get, sessions, open: vi.fn() }} />);
    expect(get).toHaveBeenCalledTimes(1);
    expect(container.innerHTML).toBe('');
  });

  it('lists the conversations and links only the known ones', () => {
    const open = vi.fn();
    const wait = { commit: 'abc12345', subject: 'feat: nova', turns: [{ sessionId: 's1' }, { sessionId: 'zzzzzzzz-9' }] };
    render(<DeployWaitLine view={{ wait, get: vi.fn(), sessions, open }} />);
    expect(screen.queryByText('Corrigir fila')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Deploy esperando · 2 turnos abertos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Corrigir fila' }));
    expect(open).toHaveBeenCalledWith('s1');
    expect(screen.getByText('Conversa zzzzzzzz')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Conversa zzzzzzzz' })).toBeNull();
  });

  it('shows three conversations and counts the rest', () => {
    const turns = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ sessionId: id }));
    render(<DeployWaitLine view={{ wait: { commit: 'abc12345', subject: 'feat: nova', turns }, get: vi.fn(), sessions, open: vi.fn() }} />);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('+2 outras')).toBeTruthy();
    expect(screen.getByText('Sai quando terminarem')).toBeTruthy();
    expect(screen.getByText('· abc12345')).toBeTruthy();
  });
});
