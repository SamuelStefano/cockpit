// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgentsHome } from './AgentsHome';

afterEach(cleanup);

const base = { views: [], bots: [], skills: [], connected: true, canEdit: true, onSave: vi.fn(), onOpen: vi.fn(), onProfile: vi.fn(), onNew: vi.fn() };

describe('AgentsHome', () => {
  it('shows the agent cards by default and renders no tab strip of its own', () => {
    render(<AgentsHome {...base} tab="escritorio" onTab={vi.fn()} />);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText('Nenhum agente ainda')).toBeTruthy();
  });

  it('names the switch Cards and Escritório', () => {
    const views = [{ bot: { id: 'a', name: 'a', label: '', instructions: '', mascot: { shape: 'blob', color: '#3b82f6' }, profile: 'full', createdAt: 0, updatedAt: 0 }, key: 'a', preview: '', unread: false, state: 'idle' }] as never;
    render(<AgentsHome {...base} views={views} tab="escritorio" onTab={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'Cards' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Lista' })).toBeNull();
  });

  it('shows the store on the Loja tab and asks for the skill list', () => {
    const onSkillList = vi.fn();
    render(<AgentsHome {...base} tab="loja" onTab={vi.fn()} onSkillList={onSkillList} />);
    expect(screen.getByRole('region', { name: 'Engenharia' })).toBeTruthy();
    expect(onSkillList).toHaveBeenCalled();
  });

  it('still shows the meeting room by URL and asks for the list', () => {
    const onMeetingsGet = vi.fn();
    render(<AgentsHome {...base} tab="reunioes" onTab={vi.fn()} onMeetingsGet={onMeetingsGet} />);
    expect(screen.getByRole('button', { name: /Nova reunião/ })).toBeTruthy();
    expect(onMeetingsGet).toHaveBeenCalled();
  });

  it('still shows the Executor by URL and asks for the state when it opens', () => {
    const onHeavyGet = vi.fn();
    render(<AgentsHome {...base} tab="executor" onTab={vi.fn()} onHeavyGet={onHeavyGet} executor={{ configured: true, label: 'PC', online: true }} />);
    expect(onHeavyGet).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('region', { name: 'Status do executor' })).toBeTruthy();
  });

  it('requests the executor state for admins only', () => {
    const onHeavyGet = vi.fn();
    render(<AgentsHome {...base} canEdit={false} tab="escritorio" onTab={vi.fn()} onHeavyGet={onHeavyGet} />);
    expect(onHeavyGet).not.toHaveBeenCalled();
  });

  it('opens the Executor tab from the Office chip', () => {
    const onTab = vi.fn();
    const views = [{ bot: { id: 'a', name: 'a', label: '', instructions: '', mascot: { shape: 'blob', color: '#3b82f6' }, profile: 'full', createdAt: 0, updatedAt: 0 }, key: 'a', preview: '', unread: false, state: 'idle' }] as never;
    render(<AgentsHome {...base} views={views} tab="escritorio" onTab={onTab} executor={{ configured: true, label: 'PC', online: true }} />);
    fireEvent.click(screen.getByRole('button', { name: 'PC online' }));
    expect(onTab).toHaveBeenCalledWith('executor');
  });

  it('lists agents by default, opens the workspace tab, and keeps the Office view behind the toggle', () => {
    const onProfile = vi.fn();
    const views = [{ bot: { id: 'a', name: 'a', label: '', instructions: '', mascot: { shape: 'blob', color: '#3b82f6' }, profile: 'full', createdAt: 0, updatedAt: 0 }, key: 'a', preview: '', unread: false, state: 'idle' }] as never;
    render(<AgentsHome {...base} views={views} onProfile={onProfile} tab="escritorio" onTab={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Workspace de a' }));
    expect(onProfile).toHaveBeenCalledWith('a', 'arquivos');
    fireEvent.click(screen.getByRole('button', { name: 'Perfil de a' }));
    expect(onProfile).toHaveBeenLastCalledWith('a', 'perfil');
    expect(screen.queryByRole('region', { name: 'Sem setor' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Escritório' }));
    expect(screen.getByRole('region', { name: 'Sem setor' })).toBeTruthy();
  });
});
