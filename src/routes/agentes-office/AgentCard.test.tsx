// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { BotView } from '../equipe/team-view';
import { AgentCard } from './AgentCard';

afterEach(cleanup);

const view = (state: BotView['state'] = 'idle', over: Partial<BotView> = {}) => ({
  bot: { id: 'ana', name: 'ana', label: 'cargo ana', instructions: '', mascot: { shape: 'blob', color: '#3b82f6' }, profile: 'full', createdAt: 0, updatedAt: 0, department: 'engineering', model: 'sonnet' },
  key: 'ana', preview: '', unread: false, state, ...over,
}) as BotView;

const handlers = () => ({ onChat: vi.fn(), onWorkspace: vi.fn(), onProfile: vi.fn() });

describe('AgentCard', () => {
  it('shows name, role, status and the sector and model line', () => {
    render(<AgentCard view={view('working')} isLeader={false} {...handlers()} />);
    expect(screen.getByText('ana')).toBeTruthy();
    expect(screen.getByText('cargo ana')).toBeTruthy();
    expect(screen.getByText('trabalhando')).toBeTruthy();
    expect(screen.getByText('Engenharia · sonnet')).toBeTruthy();
    expect(screen.queryByText('chefe')).toBeNull();
  });

  it('marks the chief and shows the live activity while the agent is active', () => {
    render(<AgentCard view={view('waiting', { preview: 'Esperando você: aprova o deploy?' })} isLeader {...handlers()} />);
    expect(screen.getByText('chefe')).toBeTruthy();
    expect(screen.getByText('Esperando você: aprova o deploy?')).toBeTruthy();
  });

  it('runs Chat, Workspace and Profile from separate buttons', () => {
    const h = handlers();
    render(<AgentCard view={view()} isLeader={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chat com ana' }));
    fireEvent.click(screen.getByRole('button', { name: 'Workspace de ana' }));
    expect(h.onProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Perfil de ana' }));
    expect(h.onChat).toHaveBeenCalledWith('ana');
    expect(h.onWorkspace).toHaveBeenCalledWith('ana');
    expect(h.onProfile).toHaveBeenCalledWith('ana');
  });

  it('never nests a button inside a button and renders the row menu', () => {
    const { container } = render(<AgentCard view={view()} isLeader={false} {...handlers()} menu={<button type="button">Mais</button>} />);
    expect(container.querySelectorAll('button button')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Mais' })).toBeTruthy();
  });

  it('keeps 44px touch targets on phone and truncates long text', () => {
    render(<AgentCard view={view()} isLeader={false} {...handlers()} />);
    for (const name of ['Chat com ana', 'Workspace de ana']) expect(screen.getByRole('button', { name }).className).toContain('pointer-coarse:min-h-11');
    expect(screen.getByRole('button', { name: 'Perfil de ana' }).className).toContain('min-h-11');
    expect(screen.getByText('ana').className).toContain('truncate');
  });
});
