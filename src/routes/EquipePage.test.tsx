// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { EquipePage } from './EquipePage';
import type { BotView } from './equipe/team-view';
import type { Cron, TeamBot } from '../../shared/protocol';
import { navFor } from '../components/chrome/nav-routes';

afterEach(cleanup);
const media = (matches: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
beforeEach(() => media(false));
const v = (id: string, over: Partial<BotView['bot']> = {}, state: BotView['state'] = 'idle'): BotView => ({
  bot: { id, name: id, label: `cargo ${id}`, instructions: '', mascot: { shape: 'blob', color: '#fff' }, profile: 'full', createdAt: 0, updatedAt: 0, ...over },
  key: id, preview: '', unread: false, state,
});
const base = () => ({
  views: [v('lia', { primary: true }, 'waiting'), v('growth', { parentId: 'lia' }, 'working')],
  connected: true, isAdmin: true, bots: [] as TeamBot[], onOpenChat: vi.fn(), onNewChat: vi.fn(),
  cron: { crons: [] as Cron[], loaded: true, onCronsGet: vi.fn(), onCronSave: vi.fn(), onCronDelete: vi.fn(), onCronRun: vi.fn() },
  memory: { memories: [], loaded: true, onList: vi.fn(), onSave: vi.fn(), onDelete: vi.fn() },
  onGo: vi.fn(),
});

describe('EquipePage before caps arrive', () => {
  it('does not bounce a direct /equipe/mundo or /equipe/memoria load to the chat', () => {
    for (const tab of ['mundo', 'memoria'] as const) {
      const p = { ...base(), isAdmin: false, capsKnown: false, tab };
      render(<EquipePage {...p} />);
      expect(p.onGo).not.toHaveBeenCalled();
    }
  });
  it('does not bounce a direct /equipe/conversas load either', () => {
    const p = { ...base(), isAdmin: false, capsKnown: false, tab: 'conversas' as const };
    render(<EquipePage {...p} />);
    expect(p.onGo).not.toHaveBeenCalled();
  });
  it('still sends a known non-admin away', () => {
    const p = { ...base(), isAdmin: false, capsKnown: true, tab: 'mundo' as const };
    render(<EquipePage {...p} />);
    expect(p.onGo).toHaveBeenCalledWith('/');
  });
});

describe('EquipePage', () => {
  it('routes the Rotinas tab to /equipe/rotinas and Memória to the existing screen', () => {
    const p = base();
    render(<EquipePage {...p} />);
    fireEvent.click(screen.getByRole('tab', { name: /Rotinas/ }));
    fireEvent.click(screen.getByRole('tab', { name: /Memória/ }));
    expect(p.onGo.mock.calls).toEqual([['/equipe/rotinas'], ['/equipe/memoria']]);
  });
  it('renders the routines inside the Rotinas tab instead of linking away', () => {
    const p = base();
    const routine: Cron = { id: 'r1', name: 'Fechar o dia', prompt: 'resume', schedule: { kind: 'daily', atMinute: 1080, weekdays: [1, 2, 3, 4, 5] }, enabled: true, createdAt: 0, botId: 'lia' };
    render(<EquipePage {...p} tab="rotinas" cron={{ ...p.cron, crons: [routine] }} bots={[v('lia').bot]} />);
    expect(screen.getByText('Fechar o dia')).toBeTruthy();
    expect(screen.getByText('Todo dia útil às 18h')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Nova rotina/ })).toBeTruthy();
    expect(p.cron.onCronsGet).toHaveBeenCalled();
  });
  it('renders the bot conversations inside the Conversas tab and loads them', () => {
    const onTeamMessagesGet = vi.fn();
    const p = { ...base(), tab: 'conversas' as const, onTeamMessagesGet, teamMessages: [{ id: 'm1', from: 'lia', to: 'growth', text: 'CI verde', ts: 1, status: 'delivered' as const, hop: 1 }] };
    render(<EquipePage {...p} />);
    expect(screen.getByRole('tab', { name: /Conversas/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('CI verde')).toBeTruthy();
    expect(onTeamMessagesGet).toHaveBeenCalledWith({ limit: 300 });
  });
  it('bounces a student off /equipe/conversas', () => {
    const p = { ...base(), isAdmin: false, tab: 'conversas' as const, onTeamMessagesGet: vi.fn() };
    render(<EquipePage {...p} />);
    expect(p.onGo).toHaveBeenCalledWith('/');
  });
  it('renders the memory screen inside the Memória tab', () => {
    const p = { ...base(), tab: 'memoria' as const };
    render(<EquipePage {...p} />);
    expect(screen.getByText('Nenhuma memória ainda')).toBeTruthy();
    expect(p.memory.onList).toHaveBeenCalled();
  });
  it('hides admin actions and the Memória tab for a student', () => {
    const p = { ...base(), isAdmin: false };
    render(<EquipePage {...p} />);
    expect(screen.queryByRole('button', { name: /Nova rotina/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Memória/ })).toBeNull();
  });
  it('bounces a student off /equipe/memoria to the home chat', () => {
    const p = { ...base(), isAdmin: false, tab: 'memoria' as const };
    render(<EquipePage {...p} />);
    expect(p.onGo).toHaveBeenCalledWith('/');
  });
  it('keeps the student menu to chat, pull requests, agents and settings', () => {
    expect(navFor('student').map((n) => n.to)).toEqual(['/', '/prs', '/agentes', '/configuracoes']);
  });
});
