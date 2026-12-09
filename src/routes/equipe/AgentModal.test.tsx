// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgentModal } from './AgentModal';
import type { TeamBot } from '../../../shared/protocol';
import type { WatchView } from './world/watch-state';

const bot = { id: 'ana1', name: 'Ana', label: 'dev', instructions: '', mascot: { shape: 'blob', color: '#fff' }, profile: 'full', createdAt: 0, updatedAt: 0 } as TeamBot;
const view = (over: Partial<WatchView>): WatchView => ({ botId: 'ana1', status: 'ready', items: [], message: null, ...over });

afterEach(cleanup);

describe('AgentModal', () => {
  it('shows loading, empty, no-session and error states', () => {
    const { rerender } = render(<AgentModal bot={bot} watch={view({ status: 'loading' })} onClose={() => {}} />);
    expect(screen.getByText('Carregando a sessão...')).toBeTruthy();
    rerender(<AgentModal bot={bot} watch={view({})} onClose={() => {}} />);
    expect(screen.getByText('Nada ainda')).toBeTruthy();
    rerender(<AgentModal bot={bot} watch={view({ status: 'no-session' })} onClose={() => {}} />);
    expect(screen.getByText('Sem sessão')).toBeTruthy();
    rerender(<AgentModal bot={bot} watch={view({ status: 'error', message: 'falhou' })} onClose={() => {}} />);
    expect(screen.getByText('falhou')).toBeTruthy();
  });
  it('renders messages, thinking and commands', () => {
    const items = [
      { kind: 'message' as const, id: 'm1', role: 'user' as const, text: 'oi' },
      { kind: 'thinking' as const, id: 'k1', text: 'pensando' },
      { kind: 'command' as const, id: 'c1', command: 'ls -la', status: 'done' as const, exit: 0 },
    ];
    render(<AgentModal bot={bot} watch={view({ items })} onClose={() => {}} />);
    expect(screen.getByText('oi')).toBeTruthy();
    expect(screen.getByText('pensando')).toBeTruthy();
    expect(screen.getByText('ls -la')).toBeTruthy();
  });
  it('closes on Esc and on click outside', () => {
    const onClose = vi.fn();
    render(<AgentModal bot={bot} watch={view({})} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
  it('shows the files shortcut only when the host provides it', () => {
    const onOpenFiles = vi.fn();
    const { rerender } = render(<AgentModal bot={bot} watch={view({})} onClose={() => {}} />);
    expect(screen.queryByText('Arquivos do agente')).toBeNull();
    rerender(<AgentModal bot={bot} watch={view({})} onClose={() => {}} onOpenFiles={onOpenFiles} />);
    fireEvent.click(screen.getByText('Arquivos do agente'));
    expect(onOpenFiles).toHaveBeenCalledOnce();
  });
});
