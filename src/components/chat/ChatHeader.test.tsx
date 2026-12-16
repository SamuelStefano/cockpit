// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ChatHeader } from './ChatHeader';
import { ChatPrDepsContext } from '../../routes/prs/chat/pr-deps-context';

vi.mock('../../routes/prs/chat/useChatPrs', () => ({
  useChatPrs: () => ({ open: false, setOpen: vi.fn(), count: 3, groups: [] }),
}));

afterEach(cleanup);

const session = { id: 's1', title: 'Minha conversa' } as never;
const msgs = [{ id: 'm1', role: 'user', text: 'oi' }] as never;

function setup(over: Partial<Parameters<typeof ChatHeader>[0]> = {}) {
  render(
    <ChatHeader
      session={session} messages={msgs} isEmpty={false} isMobile={false} contextTokens={0}
      onNew={vi.fn()} fullLoaded={false} setFullLoaded={vi.fn()} {...over}
    />,
  );
}

describe('ChatHeader', () => {
  it('starts a new conversation with a bot from the phone header, after confirming', () => {
    const onConfirm = vi.fn();
    setup({ isMobile: true, onMenu: vi.fn(), agent: { name: 'Íris', avatar: null, rotate: { busy: false, onConfirm } } });
    fireEvent.click(screen.getByLabelText('Nova conversa'));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Começar'));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('explains instead of rotating while the bot is working', () => {
    const onConfirm = vi.fn();
    setup({ isMobile: true, onMenu: vi.fn(), agent: { name: 'Íris', avatar: null, rotate: { busy: true, onConfirm } } });
    fireEvent.click(screen.getByLabelText('Nova conversa'));
    expect(screen.getByText(/está trabalhando/)).toBeTruthy();
    expect(screen.queryByText('Começar')).toBeNull();
  });

  it('shows the owner and model on a muted second line', () => {
    setup({ selectedModel: 'claude-sonnet-5-5' });
    expect(screen.getByText('Deck · Sonnet 5.5')).toBeTruthy();
  });

  it('labels an agent thread as Agente with its model', () => {
    setup({ selectedModel: 'claude-opus-4-8', agent: { name: 'Íris', avatar: <span>av</span> } as never });
    expect(screen.getByText('Íris')).toBeTruthy();
    expect(screen.getByText('Agente · Opus 4.8')).toBeTruthy();
  });

  it('is a single line with the title and a menu, no message icon or badges', () => {
    setup();
    expect(screen.getByLabelText('Renomear sessão: Minha conversa')).toBeTruthy();
    expect(screen.getByLabelText('Mais ações da conversa')).toBeTruthy();
    expect(screen.queryByLabelText('Abrir terminais')).toBeNull();
  });

  it('puts turn stats, history and export inside the menu', () => {
    setup({ lastTurn: { costUsd: 0.0123, durationMs: 4200, model: 'claude-opus-4-8' }, onOpenFull: vi.fn() });
    expect(screen.queryByText(/Último turno/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    expect(screen.getByText(/\$0\.012 · 4\.2s · opus/)).toBeTruthy();
    expect(screen.getByLabelText('Ver todas as mensagens')).toBeTruthy();
    expect(screen.getByTitle('Baixar conversa em PDF')).toBeTruthy();
  });

  it('closes the menu after an action', () => {
    const onOpenFull = vi.fn();
    setup({ onOpenFull });
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    fireEvent.click(screen.getByLabelText('Ver todas as mensagens'));
    expect(onOpenFull).toHaveBeenCalledWith('s1');
    expect(screen.queryByLabelText('Ver todas as mensagens')).toBeNull();
  });

  it('hides the menu when there is nothing to show', () => {
    setup({ isEmpty: true });
    expect(screen.queryByLabelText('Mais ações da conversa')).toBeNull();
  });

  it('toggles the terminal from a header button, only with a handler, and not from the menu', () => {
    const onTerminal = vi.fn();
    setup({ onTerminal });
    fireEvent.click(screen.getByLabelText('Abrir terminais'));
    expect(onTerminal).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    expect(screen.getAllByLabelText('Abrir terminais')).toHaveLength(1);
  });

  it('hides the context ring for an empty chat, and the clean-context action only near the limit', () => {
    setup({ contextTokens: 0 });
    expect(screen.queryByRole('button', { name: 'Recomeçar com contexto limpo' })).toBeNull();
    expect(screen.queryByLabelText(/^Contexto da conversa/)).toBeNull();
  });

  it('shows the plan usage ring in the header', () => {
    setup({ usage: { planUsage: null, stats: null } });
    expect(screen.getByRole('button', { name: /^Uso do plano/ })).toBeTruthy();
  });

  it('renames from the menu by focusing the title input', () => {
    setup({ onRename: vi.fn() });
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Renomear' }));
    expect(screen.getByLabelText('Nome da sessão')).toBeTruthy();
  });

  it('asks before deleting and deletes the open session', () => {
    const onDelete = vi.fn();
    setup({ onDelete });
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Apagar conversa' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Excluir/ }));
    expect(onDelete).toHaveBeenCalledWith('s1');
  });

  it('shows the context row in the menu', () => {
    setup({ contextTokens: 100_000, contextModel: 'claude-opus-4-8' });
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    expect(screen.getAllByRole('meter')).toHaveLength(1);
  });

  it('surfaces the new-session action over the context limit', () => {
    const onNew = vi.fn();
    setup({ contextTokens: 900_000, contextModel: 'claude-opus-4-8', onNew });
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa, contexto cheio' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Recomeçar com contexto limpo' }));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it('shows the agent instead of the session title and offers its profile in the menu', () => {
    const onProfile = vi.fn();
    setup({ agent: { name: 'Capo', avatar: <span>mascote</span>, onProfile, profileOpen: false } });
    expect(screen.queryByLabelText('Renomear sessão: Minha conversa')).toBeNull();
    expect(screen.getByText('Capo')).toBeTruthy();
    expect(screen.getByText('mascote')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    const item = screen.getByRole('menuitem', { name: 'Perfil do agente' });
    expect(item.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(item);
    expect(onProfile).toHaveBeenCalledOnce();
  });

  it('puts "Pausar agentes" in the agent menu and flips it to "Retomar agentes"', () => {
    const onSet = vi.fn();
    setup({ agent: { name: 'Capo', avatar: <span>m</span>, pause: { paused: false, onSet } } });
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pausar agentes' }));
    expect(onSet).toHaveBeenCalledWith(true);
    cleanup();
    setup({ agent: { name: 'Capo', avatar: <span>m</span>, pause: { paused: true, onSet } } });
    fireEvent.click(screen.getByLabelText('Mais ações da conversa'));
    expect(screen.getByRole('menuitem', { name: 'Retomar agentes' })).toBeTruthy();
  });
});

describe('ChatHeader phone bar', () => {
  const base = { session: { id: 's1', title: 'Relatório' } as never, messages: [], isEmpty: false, isMobile: true, contextTokens: 0, onNew: vi.fn(), fullLoaded: false, setFullLoaded: vi.fn() };

  it('shows back · chip · one "…" menu that holds the terminal row', () => {
    const onMenu = vi.fn();
    render(<ChatHeader {...base} onMenu={onMenu} onTerminal={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Conversas' }));
    expect(onMenu).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Mais ações da conversa' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abrir terminais' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    expect(screen.getAllByRole('menuitem', { name: 'Abrir terminais' })).toHaveLength(1);
  });

  it('on a fresh chat the chip says Deck and "Nova conversa" lives in the menu', () => {
    const onNew = vi.fn();
    render(<ChatHeader {...base} isEmpty onNew={onNew} onMenu={vi.fn()} />);
    expect(screen.getByText('Deck')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nova conversa' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Nova conversa' }));
    expect(onNew).toHaveBeenCalledOnce();
  });

  it('the chip opens "Trocar agente": Conversa livre plus every agent', () => {
    const onOpen = vi.fn(); const onFree = vi.fn();
    const views = [{ bot: { id: 'a1', name: 'Capo', mascot: 'bit' }, state: 'idle' }] as never;
    render(<ChatHeader {...base} onMenu={vi.fn()} agentSwitch={{ views, activeId: null, onOpen, onFree }} />);
    fireEvent.click(screen.getByRole('button', { name: /^Trocar agente/ }));
    const sheet = screen.getByRole('dialog', { name: 'Trocar agente' });
    expect(sheet.textContent).toContain('Conversa livre');
    fireEvent.click(screen.getByRole('button', { name: /Capo/ }));
    expect(onOpen).toHaveBeenCalledWith('a1');
  });

  it('shows the PR count on the phone menu item', () => {
    const deps = { connected: true, onAllPrs: vi.fn() } as never;
    render(<ChatPrDepsContext.Provider value={deps}><ChatHeader {...base} onMenu={vi.fn()} /></ChatPrDepsContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    expect(screen.getByRole('menuitem', { name: /Pull requests/ }).textContent).toContain('3');
  });

  it('Kanban moved into the menu and Vila is gone from it', () => {
    const planner = { tasks: [], onPlannerGet: vi.fn() } as never;
    render(<ChatHeader {...base} onMenu={vi.fn()} phoneTeam={{ kanban: { planner } }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    expect(screen.getByRole('menuitem', { name: 'Kanban' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Vila' })).toBeNull();
  });

  it('shows no Kanban item when the preference hides it', () => {
    render(<ChatHeader {...base} onMenu={vi.fn()} phoneTeam={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    expect(screen.queryByRole('menuitem', { name: 'Kanban' })).toBeNull();
  });

  it('names the running-conversations count inside the menu instead of a bare "1/5" in the header', () => {
    render(<ChatHeader {...base} usage={{ planUsage: null, stats: null, capacity: { live: 1, cap: 5, configCap: 5 } as never }} />);
    expect(screen.queryByText('1/5')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    expect(screen.getByText('Conversas rodando')).toBeTruthy();
    expect(screen.getByText('1 de 5')).toBeTruthy();
  });

  const planUsage = { fiveHour: 43, sevenDay: 12, resetsAt: Date.now() + 2 * 3_600_000, sevenDayResetsAt: Date.now() + 86_400_000 } as never;

  it('the "…" menu row opens the full usage sheet: session and week, each with its reset', () => {
    render(<ChatHeader {...base} onMenu={vi.fn()} usage={{ planUsage, planReadAt: Date.now(), stats: null }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Uso do plano: 43%/ }));
    expect(screen.queryByRole('menuitem', { name: /^Uso do plano/ })).toBeNull();
    const sheet = screen.getByRole('dialog', { name: 'Uso do plano e VPS' });
    expect(sheet.textContent).toContain('Sessão (5h)');
    expect(sheet.textContent).toContain('Semanal');
    expect(sheet.textContent).toContain('reseta em');
  });

  it('a fresh chat still reaches the usage through the menu', () => {
    render(<ChatHeader {...base} isEmpty onMenu={vi.fn()} usage={{ planUsage, planReadAt: Date.now(), stats: null }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    expect(screen.getByRole('menuitem', { name: /^Uso do plano: 43%/ })).toBeTruthy();
  });

  it('renaming from the menu swaps the chip for the title field', () => {
    render(<ChatHeader {...base} onMenu={vi.fn()} onRename={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Renomear' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Nome da sessão'));
  });

  describe('restart with a clean context', () => {
    const FULL = 900_000;

    it('plain chat: the menu action calls onNew', () => {
      const onNew = vi.fn();
      setup({ contextTokens: FULL, contextModel: 'claude-opus-4-8', onNew });
      fireEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa, contexto cheio' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Recomeçar com contexto limpo' }));
      expect(onNew).toHaveBeenCalledTimes(1);
    });

    it('agent chat: no dead restart button (the bot keeps one bound thread)', () => {
      setup({ contextTokens: FULL, contextModel: 'claude-opus-4-8', agent: { name: 'Capo', avatar: <span>m</span> } });
      expect(screen.queryByRole('button', { name: 'Recomeçar com contexto limpo' })).toBeNull();
    });
  });
});
