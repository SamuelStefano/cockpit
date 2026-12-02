// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { TeamBot } from '../../../../shared/protocol';
import type { MonitorLine, MonitorStatus } from '../../../../shared/bot-monitor';
import { BotMonitorModal } from './BotMonitorModal';

const hook = vi.hoisted(() => ({ value: { lines: [] as MonitorLine[], status: 'live' as MonitorStatus, error: undefined as string | undefined } }));
vi.mock('./useBotMonitor', () => ({ useBotMonitor: () => hook.value }));

const bot = { id: 'a', name: 'Ada', label: 'Ops', instructions: '', mascot: { shape: 'blob', color: '#3fd17f' }, profile: 'full', createdAt: 0, updatedAt: 0 } as TeamBot;
const noop = () => {};
const line = (over: Partial<MonitorLine>): MonitorLine => ({ id: 'x', kind: 'assistant', text: 't', at: 1, ...over });
const open = (onClose = noop) => render(<BotMonitorModal bot={bot} state="working" following={false} onClose={onClose} onTalk={noop} onOpenPc={noop} onFollow={noop} />);

afterEach(() => { cleanup(); hook.value = { lines: [], status: 'live', error: undefined }; });

describe('BotMonitorModal', () => {
  it('shows header name, role and state', () => {
    open();
    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('Ops')).toBeTruthy();
    expect(screen.getByText('Trabalhando')).toBeTruthy();
  });
  it.each([
    ['loading', 'Carregando a atividade...'],
    ['no-session', 'Este bot não tem sessão ativa no momento.'],
    ['denied', 'Você não tem permissão para ver esta atividade.'],
    ['live', 'Nenhuma atividade ainda.'],
  ] as const)('shows the %s state', (status, text) => {
    hook.value = { lines: [], status, error: undefined };
    open();
    expect(screen.getByText(text)).toBeTruthy();
  });
  it('shows the error message', () => {
    hook.value = { lines: [], status: 'live', error: 'boom' };
    open();
    expect(screen.getByRole('alert').textContent).toContain('boom');
  });
  it('keeps thinking collapsed and renders tool lines in mono', () => {
    hook.value = { status: 'live', error: undefined, lines: [line({ id: '1', kind: 'thinking', text: 'hmm' }), line({ id: '2', kind: 'tool', tool: 'shell', text: 'ls -la' }), line({ id: '3', kind: 'user', text: 'oi' })] };
    open();
    expect((document.querySelector('details') as HTMLDetailsElement).open).toBe(false);
    expect(screen.getByText('Pensamento')).toBeTruthy();
    expect(screen.getByText('ls -la').closest('div')?.className).toContain('font-mono');
    expect(screen.getByText('oi')).toBeTruthy();
  });
  it('closes on Escape', () => {
    const onClose = vi.fn();
    open(onClose);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
  it('fires the Conversar action', () => {
    const onTalk = vi.fn();
    render(<BotMonitorModal bot={bot} state="idle" following={false} onClose={noop} onTalk={onTalk} onOpenPc={noop} onFollow={noop} />);
    fireEvent.click(screen.getByText('Conversar'));
    expect(onTalk).toHaveBeenCalled();
  });
});
