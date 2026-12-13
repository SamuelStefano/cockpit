// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RondaRow } from './world/ronda-view';
import { RondaPanel } from './RondaPanel';
import type { RondaActions } from './RondaRowCard';

const rows: RondaRow[] = [
  { item: { kind: 'task', key: 't:t1', taskId: 't1', since: 0 }, title: 'Fazer X', detail: 'tarefa aberta sem dono', age: 'há 2 d', action: 'assign' },
  { item: { kind: 'hop', key: 'h:m1', msgId: 'mheld0001', from: 'a', to: 'b', cause: 'hops', resendable: true, since: 1 }, title: 'Recado', detail: 'retido', age: 'há 2 h', action: 'resend' },
  { item: { kind: 'question', key: 'q:a', agentId: 'abot', since: 2 }, title: 'A fez uma pergunta', detail: 'esperando', age: 'agora', action: 'answer' },
  { item: { kind: 'pause', key: 'pause', by: 'admin', since: 3 }, title: 'Equipe pausada', detail: '', age: 'agora', action: 'resume' },
];
const actions = (): RondaActions => ({
  bots: [{ id: 'bot1', name: 'Ada' }],
  questions: [{ botId: 'abot', sessionKey: 's', at: 2, questions: [{ question: 'Qual?', header: 'h', multiSelect: false, options: [{ label: 'Sim' }] }] }],
  onAnswer: vi.fn(), onResume: vi.fn(), onResend: vi.fn(), onAssign: vi.fn(),
});

describe('RondaPanel', () => {
  afterEach(cleanup);

  it('warns about a date already past in the question', () => {
    const questions = [{ botId: 'abot', sessionKey: 's', at: Date.parse('2020-01-01T12:00:00-03:00'), questions: [{ question: 'Qual?', header: 'h', multiSelect: false, options: [{ label: 'Qua 02/01' }] }] }];
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={{ bots: [], questions }} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Cita uma data que já passou: 02/01')).toBeTruthy();
  });

  it('shows loading and offline without looking empty', () => {
    render(<RondaPanel view={{ status: 'loading' }} count={null} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Carregando a ronda...')).toBeTruthy();
    expect(screen.queryByText('Nada parado')).toBeNull();
    cleanup();
    render(<RondaPanel view={{ status: 'offline' }} count={null} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('shows the clear state when nothing is stuck', () => {
    render(<RondaPanel view={{ status: 'live', rows: [] }} count={0} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Precisa de você (0)')).toBeTruthy();
    expect(screen.getByText('Nada parado')).toBeTruthy();
  });

  it('unblocks each item in one tap', () => {
    const a = actions();
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={a} onDone={onDone} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Atribuir' }));
    expect(a.onAssign).toHaveBeenCalledWith('t1', 'bot1');
    fireEvent.click(screen.getByRole('button', { name: 'Liberar' }));
    expect(a.onResend).toHaveBeenCalledWith('mheld0001', undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    expect(a.onAnswer).toHaveBeenCalledWith('abot', 'Sim');
    fireEvent.click(screen.getByRole('button', { name: 'Retomar' }));
    expect(a.onResume).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar a ronda' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('releases a text with a secret only after a confirmation', () => {
    const a = actions();
    const masked: RondaRow = { ...rows[1], item: { kind: 'hop', key: 'h:m1', msgId: 'mheld0001', from: 'a', to: 'b', cause: 'hops', resendable: true, masked: true, since: 1 } };
    render(<RondaPanel view={{ status: 'live', rows: [masked] }} count={1} actions={a} onDone={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Liberar' }));
    expect(a.onResend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Liberar o original' }));
    expect(a.onResend).toHaveBeenCalledWith('mheld0001', true);
  });

  it('keeps the item when convening, since the meeting has not started yet', () => {
    const onConvene = vi.fn();
    const onDone = vi.fn();
    render(<RondaPanel view={{ status: 'live', rows: [rows[2]] }} count={1} actions={{ ...actions(), onConvene }} onDone={onDone} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Convocar reunião' }));
    expect(onConvene).toHaveBeenCalledWith({ participants: ['abot'], question: 'A fez uma pergunta' }, expect.any(Function));
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows no unblock buttons without actions', () => {
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={{ bots: [], questions: [] }} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Liberar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retomar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Convocar reunião' })).toBeNull();
  });

  it('shows the sleep summary and dismisses it', () => {
    const onDismissSummary = vi.fn();
    const summary = { resolved: 1, added: 0, finished: 0, lines: ['1 resolvido', 'Resolvido: Fazer X'] };
    render(<RondaPanel view={{ status: 'live', rows: [] }} count={0} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} summary={summary} onDismissSummary={onDismissSummary} />);
    expect(screen.getByText('Resolvido: Fazer X')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Dispensar resumo'));
    expect(onDismissSummary).toHaveBeenCalled();
  });

  it('shows a filter chip that clears the project filter', () => {
    const onClear = vi.fn();
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} filter={{ label: 'Projeto: itera', onClear }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar o filtro de projeto' }));
    expect(onClear).toHaveBeenCalled();
  });
});
