// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { BotFilesApi } from '../equipe/equipe-props';
import { AgentWorkspace } from './AgentWorkspace';
import { draftStash } from './useWorkspaceEditor';

afterEach(() => { cleanup(); draftStash.clear(); vi.restoreAllMocks(); });

const now = Date.now();
const api = (over: Partial<BotFilesApi> = {}): BotFilesApi => ({
  botFiles: { capo1: [{ path: 'antigo.md', size: 10, mtime: now - 40 * 86_400_000 }, { path: 'mock/tela.png', size: 2048, mtime: now }] },
  botFileData: {},
  onBotFilesGet: vi.fn(),
  onBotFileGet: vi.fn(),
  ...over,
});

describe('AgentWorkspace', () => {
  it('lists files in the tree and asks for the listing', () => {
    const a = api();
    const r = render(<AgentWorkspace botId="capo1" api={a} connected />);
    expect(a.onBotFilesGet).toHaveBeenCalledWith('capo1');
    expect(r.getByLabelText('Hoje').textContent).toContain('tela.png');
    expect(r.getByText('Escolha um arquivo ao lado para ver o conteúdo.')).toBeTruthy();
  });

  it('shows the picked file in the viewer, re-reading it', () => {
    const a = api({ botFileData: { 'capo1:antigo.md': { status: 'ok', mime: 'text/markdown', size: 9, url: '', text: '**negrito**' } } });
    const r = render(<AgentWorkspace botId="capo1" api={a} connected />);
    fireEvent.click(r.getByText('antigo.md'));
    expect(a.onBotFileGet).toHaveBeenCalledWith('capo1', 'antigo.md', true);
    expect(r.getByText('negrito').tagName).toBe('STRONG');
    fireEvent.click(r.getByRole('button', { name: 'Fechar' }));
    expect(r.getByText('Escolha um arquivo ao lado para ver o conteúdo.')).toBeTruthy();
  });

  it('empty workspace says so', () => {
    const r = render(<AgentWorkspace botId="capo1" api={api({ botFiles: { capo1: [] } })} connected />);
    expect(r.getByText('Nenhum arquivo ainda')).toBeTruthy();
  });

  it('students see no edit controls', () => {
    const a = api({ botFileData: { 'capo1:antigo.md': { status: 'ok', mime: 'text/markdown', size: 2, url: '', text: 'oi' } }, onBotFilePut: vi.fn(() => true) });
    const r = render(<AgentWorkspace botId="capo1" api={a} connected />);
    fireEvent.click(r.getByText('antigo.md'));
    expect(r.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(r.queryByRole('button', { name: 'Novo arquivo' })).toBeNull();
  });

  it('admin edits, marks dirty and saves with Ctrl+S and the mtime of the copy it read, not the listing one', () => {
    const put = vi.fn(() => true);
    const a = api({ botFileData: { 'capo1:antigo.md': { status: 'ok', mime: 'text/markdown', size: 2, url: '', text: 'oi', mtime: 1234 } }, onBotFilePut: put, botFileSaves: {} });
    const r = render(<AgentWorkspace botId="capo1" api={a} connected canEdit />);
    fireEvent.click(r.getByText('antigo.md'));
    fireEvent.click(r.getByRole('button', { name: 'Editar' }));
    const box = r.getByLabelText('Editar antigo.md');
    fireEvent.change(box, { target: { value: 'oi de novo' } });
    expect(r.getByLabelText('Alterações não salvas')).toBeTruthy();
    fireEvent.keyDown(box, { key: 's', ctrlKey: true });
    expect(put).toHaveBeenCalledWith('capo1', 'antigo.md', 'oi de novo', 1234);
  });

  it('shows the conflict copy when the server refuses', () => {
    const put = vi.fn(() => true);
    const base = { botFileData: { 'capo1:antigo.md': { status: 'ok' as const, mime: 'text/markdown', size: 2, url: '', text: 'oi' } }, onBotFilePut: put };
    const r = render(<AgentWorkspace botId="capo1" api={api({ ...base, botFileSaves: {} })} connected canEdit />);
    fireEvent.click(r.getByText('antigo.md'));
    fireEvent.click(r.getByRole('button', { name: 'Editar' }));
    fireEvent.change(r.getByLabelText('Editar antigo.md'), { target: { value: 'x' } });
    fireEvent.click(r.getByRole('button', { name: 'Salvar' }));
    r.rerender(<AgentWorkspace botId="capo1" api={api({ ...base, botFileSaves: { 'capo1:antigo.md': { status: 'saving' } } })} connected canEdit />);
    r.rerender(<AgentWorkspace botId="capo1" api={api({ ...base, botFileSaves: { 'capo1:antigo.md': { status: 'error', error: 'conflito' } } })} connected canEdit />);
    expect(r.getByRole('alert').textContent).toBe('O arquivo mudou desde que você abriu. Recarregue antes de salvar.');
  });

  it('creates a new .md file with base mtime 0 so it cannot overwrite', () => {
    const put = vi.fn(() => true);
    const r = render(<AgentWorkspace botId="capo1" api={api({ onBotFilePut: put, botFileSaves: {} })} connected canEdit />);
    fireEvent.click(r.getByRole('button', { name: 'Novo arquivo' }));
    fireEvent.change(r.getByLabelText('Nome do novo arquivo'), { target: { value: 'notas' } });
    fireEvent.click(r.getByRole('button', { name: 'Criar' }));
    fireEvent.change(r.getByLabelText('Editar notas.md'), { target: { value: '# notas' } });
    fireEvent.click(r.getByRole('button', { name: 'Salvar' }));
    expect(put).toHaveBeenCalledWith('capo1', 'notas.md', '# notas', 0);
  });
  const editing = () => {
    const a = api({ botFileData: { 'capo1:antigo.md': { status: 'ok', mime: 'text/markdown', size: 2, url: '', text: 'oi', mtime: 1 } }, onBotFilePut: vi.fn(() => true), botFileSaves: {} });
    const r = render(<AgentWorkspace botId="capo1" api={a} connected canEdit />);
    fireEvent.click(r.getByText('antigo.md'));
    fireEvent.click(r.getByRole('button', { name: 'Editar' }));
    fireEvent.change(r.getByLabelText('Editar antigo.md'), { target: { value: 'rascunho' } });
    return { a, r };
  };

  it('Cancelar asks before dropping unsaved edits', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { r } = editing();
    fireEvent.click(r.getByRole('button', { name: 'Cancelar' }));
    expect((r.getByLabelText('Editar antigo.md') as HTMLTextAreaElement).value).toBe('rascunho');
    confirm.mockReturnValue(true);
    fireEvent.click(r.getByRole('button', { name: 'Cancelar' }));
    expect(r.queryByLabelText('Editar antigo.md')).toBeNull();
  });

  it('keeps the unsaved draft across a tab switch and warns on page unload', () => {
    const { a, r } = editing();
    const ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    r.unmount();
    const back = render(<AgentWorkspace botId="capo1" api={a} connected canEdit />);
    expect((back.getByLabelText('Editar antigo.md') as HTMLTextAreaElement).value).toBe('rascunho');
    back.rerender(<AgentWorkspace botId="lead1" api={{ ...a, botFiles: { ...a.botFiles, lead1: [] } }} connected canEdit />);
    expect(back.queryByLabelText('Editar antigo.md')).toBeNull();
    back.rerender(<AgentWorkspace botId="capo1" api={a} connected canEdit />);
    expect((back.getByLabelText('Editar antigo.md') as HTMLTextAreaElement).value).toBe('rascunho');
  });

  it('seeds a missing settings.json with {} and saves it as a new file', () => {
    const put = vi.fn(() => true);
    const r = render(<AgentWorkspace botId="capo1" api={api({ onBotFilePut: put, botFileSaves: {} })} connected canEdit />);
    fireEvent.click(r.getByRole('button', { name: 'Criar settings.json' }));
    expect((r.getByLabelText('Editar .claude/settings.json') as HTMLTextAreaElement).value).toBe('{}');
    expect(r.getByText('Permissões do agente: mudanças valem no próximo turno.')).toBeTruthy();
    fireEvent.click(r.getByRole('button', { name: 'Salvar' }));
    expect(put).toHaveBeenCalledWith('capo1', '.claude/settings.json', '{}', 0);
  });

  it('lists settings.json under .claude and blocks Salvar on invalid JSON', () => {
    const put = vi.fn(() => true);
    const a = api({
      botFiles: { capo1: [{ path: '.claude/settings.json', size: 2, mtime: now }] },
      botFileData: { 'capo1:.claude/settings.json': { status: 'ok', mime: 'application/json', size: 2, url: '', text: '{}', mtime: 7 } },
      onBotFilePut: put, botFileSaves: {},
    });
    const r = render(<AgentWorkspace botId="capo1" api={a} connected canEdit />);
    expect(r.getByLabelText('.claude').textContent).toContain('settings.json');
    expect(r.queryByRole('button', { name: 'Criar settings.json' })).toBeNull();
    fireEvent.click(r.getByText('settings.json'));
    fireEvent.click(r.getByRole('button', { name: 'Editar' }));
    fireEvent.change(r.getByLabelText('Editar .claude/settings.json'), { target: { value: '{\n  "a": 1,\n  oops\n}' } });
    expect(r.getByRole('alert').textContent).toBe('JSON inválido na linha 3');
    expect((r.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(r.getByLabelText('Editar .claude/settings.json'), { target: { value: '{"a":1}' } });
    expect((r.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('AgentWorkspace empty states', () => {
  const empty = (over: Partial<BotFilesApi> = {}) => api({ botFiles: { capo1: [] }, ...over });

  it('says a full-profile agent works elsewhere, naming only the relative folder', () => {
    const r = render(<AgentWorkspace botId="capo1" api={empty()} connected worksElsewhere />);
    expect(r.container.textContent).toContain('trabalha em outra pasta');
    expect(r.container.textContent).toContain('bots/capo1/workspace');
    expect(r.container.textContent).not.toContain('/home');
  });

  it('stays neutral for a restricted agent', () => {
    const r = render(<AgentWorkspace botId="capo1" api={empty()} connected />);
    expect(r.container.textContent).not.toContain('outra pasta');
    expect(r.container.textContent).toContain('bots/capo1/workspace');
  });

  it('shows a listing error as an error, not as an empty folder', () => {
    const a = empty({ botFilesErrors: { capo1: 'bot não encontrado' } });
    const r = render(<AgentWorkspace botId="capo1" api={a} connected worksElsewhere />);
    expect(r.queryByText('Nenhum arquivo ainda')).toBeNull();
    expect(r.getByText('Não deu para carregar os arquivos')).toBeTruthy();
    fireEvent.click(r.getByRole('button', { name: 'Tentar de novo' }));
    expect(a.onBotFilesGet).toHaveBeenCalledTimes(2);
  });

  it('does not look empty while loading', () => {
    const r = render(<AgentWorkspace botId="capo1" api={api({ botFiles: {} })} connected worksElsewhere />);
    expect(r.queryByText('Nenhum arquivo ainda')).toBeNull();
    expect(r.container.textContent).not.toContain('outra pasta');
  });
});
