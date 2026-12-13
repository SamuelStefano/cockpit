// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RondaRow } from './world/ronda-view';
import { RondaPanel } from './RondaPanel';
import type { RondaActions } from './RondaRowCard';
import { pruneDrafts } from './ronda-drafts';

const rows: RondaRow[] = [
  { item: { kind: 'task', key: 't:t1', taskId: 't1', since: 0 }, title: 'Fazer X', detail: 'tarefa aberta sem dono', age: 'há 2 d', action: 'assign' },
  { item: { kind: 'hop', key: 'h:m1', msgId: 'mheld0001', from: 'a', to: 'b', cause: 'hops', resendable: true, since: 1 }, title: 'Recado', detail: 'retido', age: 'há 2 h', action: 'resend' },
  { item: { kind: 'question', key: 'q:a', agentId: 'abot', since: 2 }, title: 'Pergunta de A', detail: 'esperando', age: 'agora', action: 'answer' },
  { item: { kind: 'pause', key: 'pause', by: 'admin', since: 3 }, title: 'Equipe pausada', detail: '', age: 'agora', action: 'resume' },
];
const actions = (): RondaActions => ({
  bots: [{ id: 'bot1', name: 'Ada' }],
  questions: [{ botId: 'abot', sessionKey: 's', at: 2, questions: [{ question: 'Qual?', header: 'h', multiSelect: false, options: [{ label: 'Sim' }] }] }],
  onAnswer: vi.fn(), onResume: vi.fn(), onResend: vi.fn(), onAssign: vi.fn(),
});

describe('RondaPanel', () => {
  afterEach(() => { cleanup(); pruneDrafts([]); });

  const dated = (question: string, label: string) => [{ botId: 'abot', sessionKey: 's', at: Date.parse('2020-01-01T12:00:00-03:00'), questions: [{ question, header: 'h', multiSelect: false, options: [{ label }] }] }];

  it('disables a choice whose date already passed', () => {
    const onAnswer = vi.fn();
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={{ bots: [], questions: dated('Qual?', 'Qua 02/01'), onAnswer }} onDone={vi.fn()} onClose={vi.fn()} />);
    const chip = screen.getByRole('button', { name: 'Qua 02/01' });
    expect((chip as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('já passou')).toBeTruthy();
    expect(screen.queryByText(/Cita/)).toBeNull();
  });

  it('keeps a note when only the question text has a past date', () => {
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={{ bots: [], questions: dated('Sai Qua 02/01?', 'Sim'), onAnswer: vi.fn() }} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Cita uma data que já passou: 02/01')).toBeTruthy();
  });

  it('keeps a choice enabled, with the note, when another of its dates is ahead', () => {
    for (const label of ['Manter 02/01 e 20/12/2099', 'Qua 02/01 ou 20/12/2099', 'Adiar de 02/01 para 20/12/2099']) {
      render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={{ bots: [], questions: dated('Qual?', label), onAnswer: vi.fn() }} onDone={vi.fn()} onClose={vi.fn()} />);
      expect((screen.getByRole('button', { name: label }) as HTMLButtonElement).disabled, label).toBe(false);
      expect(screen.getByText('Cita uma data que já passou: 02/01')).toBeTruthy();
      cleanup();
    }
  });

  it('keeps a choice enabled when the date sits mid-sentence', () => {
    const label = 'Cobrar quem não pagou até 02/01';
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={{ bots: [], questions: dated('Qual?', label), onAnswer: vi.fn() }} onDone={vi.fn()} onClose={vi.fn()} />);
    expect((screen.getByRole('button', { name: label }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText('Cita uma data que já passou: 02/01')).toBeTruthy();
    expect(screen.queryByText('já passou')).toBeNull();
  });

  it('disables a choice made of two dates that both passed', () => {
    const label = 'Qui 02/01, 17h30 ou Sex 03/01';
    render(<RondaPanel view={{ status: 'live', rows }} count={4} actions={{ bots: [], questions: dated('Qual?', label), onAnswer: vi.fn() }} onDone={vi.fn()} onClose={vi.fn()} />);
    expect((screen.getByRole('button', { name: label }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not overwrite typed text when a choice is tapped offline', () => {
    render(<RondaPanel view={{ status: 'live', rows: [rows[2]] }} count={1} actions={{ ...actions(), onAnswer: vi.fn(() => false) }} onDone={vi.fn()} onClose={vi.fn()} />);
    const input = screen.getByLabelText('Responder') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'meu texto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    expect(input.value).toBe('meu texto');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeTruthy();
  });

  it('keeps the text after a failed send and retries only on tap', () => {
    const onAnswer = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const onDone = vi.fn();
    render(<RondaPanel view={{ status: 'live', rows: [rows[2]] }} count={1} actions={{ ...actions(), onAnswer }} onDone={onDone} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    expect((screen.getByLabelText('Responder') as HTMLInputElement).value).toBe('Sim');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    expect(onAnswer).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onAnswer).toHaveBeenCalledTimes(2);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  const answerPanel = (a: RondaActions) => render(<RondaPanel view={{ status: 'live', rows: [rows[2]] }} count={1} actions={a} onDone={vi.fn()} onClose={vi.fn()} />);
  const field = () => screen.getByLabelText('Responder') as HTMLInputElement;

  it('brings the text back when a sent answer is refused and the card returns', () => {
    const a = { ...actions(), onAnswer: vi.fn(() => true) };
    answerPanel(a);
    fireEvent.change(field(), { target: { value: 'minha resposta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    cleanup();
    pruneDrafts(a.questions);
    answerPanel(a);
    expect(field().value).toBe('minha resposta');
    expect(a.onAnswer).toHaveBeenCalledTimes(1);
  });

  it('brings a tapped option back, still replaceable by another tap', () => {
    const a = { ...actions(), onAnswer: vi.fn(() => true) };
    answerPanel(a);
    fireEvent.click(screen.getByRole('button', { name: 'Sim' }));
    cleanup();
    answerPanel(a);
    expect(field().value).toBe('Sim');
  });

  it('drops the draft once the question is gone, and never shows it on a newer one', () => {
    const a = actions();
    answerPanel(a);
    fireEvent.change(field(), { target: { value: 'velho' } });
    cleanup();
    answerPanel({ ...a, questions: [{ ...a.questions[0], at: 3 }] });
    expect(field().value).toBe('');
    cleanup();
    pruneDrafts([]);
    answerPanel(a);
    expect(field().value).toBe('');
  });

  it('puts the meeting link on the last line of the card', () => {
    answerPanel({ ...actions(), onConvene: vi.fn() });
    expect(screen.getByRole('listitem').lastElementChild).toBe(screen.getByRole('button', { name: 'Convocar reunião' }));
  });

  it('opens an ownerless task from its row', () => {
    const onOpenTask = vi.fn();
    render(<RondaPanel view={{ status: 'live', rows: [rows[0]] }} count={1} actions={{ ...actions(), onOpenTask }} onDone={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Fazer X/ }));
    expect(onOpenTask).toHaveBeenCalledWith('t1');
  });

  it('shows loading and offline without looking empty', () => {
    render(<RondaPanel view={{ status: 'loading' }} count={null} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Carregando a ronda...')).toBeTruthy();
    expect(screen.queryByText('Nada esperando você')).toBeNull();
    cleanup();
    render(<RondaPanel view={{ status: 'offline' }} count={null} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('shows the clear state when nothing is stuck', () => {
    render(<RondaPanel view={{ status: 'live', rows: [] }} count={0} actions={actions()} onDone={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('Precisa de você (0)')).toBeTruthy();
    expect(screen.getByText('Nada esperando você')).toBeTruthy();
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
    expect(onConvene).toHaveBeenCalledWith({ participants: ['abot'], question: 'Pergunta de A' }, expect.any(Function));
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
