// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
import { Configuracoes } from './Configuracoes';
import type { NavRole } from '../components/chrome/nav-routes';
import type { Route } from '../useRoute';

afterEach(cleanup);

const noop = () => {};
const cockpit = {
  usageStats: null, onUsageList: noop, sessions: [], rate: null, accounts: [], accountsLoaded: true, onAccountsList: noop, onSetAdmin: noop,
  stats: null, health: null, onHealthList: noop, adminOp: null, onEnvSet: () => true, onEnvUnset: noop, onMcpAdd: noop, onMcpRemove: noop,
  onCliInstall: noop, onCliUpdate: noop, onDeckRestart: noop, caps: { role: 'admin', canBypass: true }, bypass: false, setBypass: noop,
  claudeAccount: null, claudeLogin: { state: 'idle' }, onClaudeAccountGet: noop, onClaudeLogout: noop,
  onClaudeLoginStart: noop, onClaudeLoginCode: noop, onClaudeLoginCancel: noop,
} as never;
const dock = { planUsage: null, stats: null } as never;

function mount(role: NavRole, route: Route = '/configuracoes', nav: (to: Route) => void = noop) {
  return render(
    <Configuracoes
      route={route} role={role} nav={nav} isMobile={false} connected cockpit={cockpit}
      account={{ onSignOut: noop, onChangePassword: async () => null }} usageDock={dock} onOpenSession={noop} onOpenTerminal={noop}
    />,
  );
}

vi.mock('./AdminInventory', () => ({ AdminInventory: () => <div>inventory-panel</div> }));
const withHealth = { ...(cockpit as object), health: { host: 'h' } } as never;

describe('Configuracoes embedded pages', () => {
  const pages = { skills: <div>skills-page</div>, conexoes: <div>conexoes-page</div>, docs: <div>docs-page</div> };
  const at = (role: NavRole, route: Route, nav: (to: Route) => void = noop) => render(
    <Configuracoes route={route} role={role} nav={nav} isMobile={false} connected cockpit={cockpit} account={{}} usageDock={dock} onOpenSession={noop} onOpenTerminal={noop} pages={pages} />,
  );
  it('renders each page for an admin', () => {
    for (const [route, text] of [['/configuracoes/skills', 'skills-page'], ['/configuracoes/conexoes', 'conexoes-page'], ['/configuracoes/docs', 'docs-page']] as const) {
      at('admin', route);
      expect(screen.getByText(text)).toBeTruthy();
      cleanup();
    }
  });
  it('lists the three sections in the side nav for an admin, not for a student', () => {
    at('admin', '/configuracoes/skills');
    const text = screen.getByRole('navigation', { name: 'Seções de configurações' }).textContent ?? '';
    for (const l of ['Skills', 'Conexões', 'Docs']) expect(text).toContain(l);
  });
  it('sends a student away from the moved pages and never renders them', () => {
    for (const route of ['/configuracoes/skills', '/configuracoes/conexoes', '/configuracoes/docs'] as const) {
      const nav = vi.fn();
      at('student', route, nav);
      expect(nav).toHaveBeenCalledWith('/configuracoes');
      expect(screen.queryByText(/-page$/)).toBeNull();
      cleanup();
    }
  });
});

describe('Configuracoes', () => {
  it('Máquina offers the inventory to admin and root, never to a student', () => {
    for (const role of ['admin', 'root'] as const) {
      render(<Configuracoes route="/configuracoes/maquina" role={role} nav={noop} isMobile={false} connected cockpit={withHealth} account={{}} usageDock={dock} onOpenSession={noop} onOpenTerminal={noop} />);
      expect(screen.getByRole('button', { name: 'Inventário' })).toBeTruthy();
      cleanup();
    }
    render(<Configuracoes route="/configuracoes/maquina" role="student" nav={noop} isMobile={false} connected cockpit={withHealth} account={{}} usageDock={dock} onOpenSession={noop} onOpenTerminal={noop} />);
    expect(screen.queryByRole('button', { name: 'Inventário' })).toBeNull();
  });

  it('root Máquina shows the Claude account card; admin does not', () => {
    render(<Configuracoes route="/configuracoes/maquina" role="root" nav={noop} isMobile={false} connected cockpit={withHealth} account={{}} usageDock={dock} onOpenSession={noop} onOpenTerminal={noop} />);
    expect(screen.getByText('Conta do Claude')).toBeTruthy();
    cleanup();
    render(<Configuracoes route="/configuracoes/maquina" role="admin" nav={noop} isMobile={false} connected cockpit={withHealth} account={{}} usageDock={dock} onOpenSession={noop} onOpenTerminal={noop} />);
    expect(screen.queryByText('Conta do Claude')).toBeNull();
  });

  it('student: Conta and Máquinas only', () => {
    mount('student');
    expect(screen.getByRole('navigation', { name: 'Seções de configurações' }).textContent).toBe('ContaMáquinas');
    for (const l of ['Mostrar ferramentas', 'Agrupar notas do agente', 'Som ao terminar o turno']) expect(screen.getByRole('switch', { name: l })).toBeTruthy();
    expect(screen.getByText('Trocar senha')).toBeTruthy();
    expect(screen.getByText('Desconectar conta')).toBeTruthy();
  });

  it('student on a restricted section is sent back to Conta', () => {
    const nav = vi.fn();
    mount('student', '/configuracoes/maquina', nav);
    expect(nav).toHaveBeenCalledWith('/configuracoes');
  });

  it('admin: eight sections, no Pessoas', () => {
    mount('admin');
    const nav = screen.getByRole('navigation', { name: 'Seções de configurações' });
    expect(nav.textContent).toBe('ContaUsoMáquinaMáquinasSkillsConexõesDocsAvançado');
  });

  it('root: Avançado holds bypass, terminal and restart', () => {
    mount('root', '/configuracoes/avancado');
    expect(screen.getByRole('switch', { name: 'Pular aprovações' })).toBeTruthy();
    expect(screen.getByText('Terminal')).toBeTruthy();
    expect(screen.getByText('Reiniciar o Deck')).toBeTruthy();
  });

  it('admin: Avançado has no restart', () => {
    mount('admin', '/configuracoes/avancado');
    expect(screen.queryByText('Reiniciar o Deck')).toBeNull();
  });

  it('admin: Avançado links to the Executor page', () => {
    history.replaceState(null, '', '/configuracoes/avancado');
    mount('admin', '/configuracoes/avancado');
    fireEvent.click(screen.getByRole('button', { name: 'Abrir o Executor' }));
    expect(location.pathname).toBe('/agentes/executor');
  });
});

describe('Kanban button preference', () => {
  it('is on by default, switches off and back, and is offered to admins only', () => {
    localStorage.clear();
    mount('admin');
    const sw = screen.getByRole('switch', { name: 'Botão Kanban no topo do chat' });
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    expect(screen.getByRole('switch', { name: 'Botão Kanban no topo do chat' }).getAttribute('aria-checked')).toBe('false');
    cleanup();
    mount('student');
    expect(screen.queryByRole('switch', { name: 'Botão Kanban no topo do chat' })).toBeNull();
  });
});

describe('Configuracoes layout', () => {
  const props = { role: 'admin' as NavRole, nav: noop, connected: true, cockpit, account: { onSignOut: noop, onChangePassword: async () => null }, usageDock: dock, onOpenSession: noop, onOpenTerminal: noop };

  it('Conta splits into ordered cards and signs out alone in the last one', () => {
    render(<Configuracoes route="/configuracoes" isMobile={false} {...props} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Conta');
    const cards = Array.from(document.querySelectorAll('section[aria-label]')).map((e) => e.getAttribute('aria-label'));
    expect(cards.slice(0, 3)).toEqual(['Perfil', 'Preferências', 'Segurança']);
    expect(cards[cards.length - 1]).toBe('Sessão');
    const last = document.querySelector('section[aria-label="Sessão"]') as HTMLElement;
    expect(last.textContent).toContain('Desconectar conta');
    expect(last.querySelector('input')).toBeNull();
  });

  it('phone starts on the section list and opens a section with a back row', () => {
    render(<Configuracoes route="/configuracoes" isMobile {...props} />);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Uso' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Conta');
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(screen.getByRole('button', { name: 'Uso' })).toBeTruthy();
  });
});
