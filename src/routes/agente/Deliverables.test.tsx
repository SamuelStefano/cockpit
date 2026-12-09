// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { BotFilesApi } from '../equipe/equipe-props';
import { Deliverables } from './Deliverables';

afterEach(cleanup);

const api = (over: Partial<BotFilesApi> = {}): BotFilesApi => ({
  botFiles: { entregas: [{ path: 'relatorio.md', size: 9, mtime: Date.now() }] },
  botFileData: { 'entregas:relatorio.md': { status: 'ok', mime: 'text/markdown', size: 9, url: '', text: '**negrito**' } },
  onBotFilesGet: vi.fn(),
  onBotFileGet: vi.fn(),
  ...over,
});

describe('Deliverables', () => {
  it('lists, previews and offers no editing', () => {
    const a = api();
    const r = render(<Deliverables api={a} connected />);
    expect(a.onBotFilesGet).toHaveBeenCalled();
    fireEvent.click(r.getByText('relatorio.md'));
    expect(a.onBotFileGet).toHaveBeenCalledWith('entregas', 'relatorio.md', true);
    expect(r.getByText('negrito').tagName).toBe('STRONG');
    expect(r.queryByRole('button', { name: /Editar|Salvar|Excluir/ })).toBeNull();
  });

  it('shows the empty state', () => {
    const r = render(<Deliverables api={api({ botFiles: { entregas: [] } })} connected />);
    expect(r.getByText('Nenhum arquivo em ~/entregas.')).toBeTruthy();
  });
});
