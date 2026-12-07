import { Badge, Icon, type IconName } from '../../primitives';
import type { Route } from '../../../useRoute';
import type { NavRole } from '../nav-routes';
import { canOpen } from '../rail/rail-order';
import { isAgentsRoute } from './sidebar-nav';

export type TabId = 'chats' | 'agentes' | 'ajustes' | 'mais';

interface Tab { id: TabId; label: string; icon: IconName }

const TABS: Tab[] = [
  { id: 'chats', label: 'Chats', icon: 'message' },
  { id: 'agentes', label: 'Agentes', icon: 'users' },
  { id: 'ajustes', label: 'Ajustes', icon: 'sliders' },
  { id: 'mais', label: 'Mais', icon: 'ellipsis' },
];

// Tabs a role can open: the route tabs follow the same menu list as the sidebar.
export function tabsFor(role: NavRole): Tab[] {
  return TABS.filter((t) => (t.id === 'agentes' ? canOpen(role, '/agentes') : t.id === 'ajustes' ? canOpen(role, '/configuracoes') : true));
}

interface MobileTabBarProps {
  role: NavRole;
  route: Route;
  pending?: number;
  onNavigate: (to: Route) => void;
  onConversations: () => void;
  onMore: () => void;
}

// Phone bottom bar. The app root already pads the bottom safe-area inset, so the bar adds none;
// the page hides it while the keyboard is open.
export function MobileTabBar({ role, route, pending = 0, onNavigate, onConversations, onMore }: MobileTabBarProps) {
  return (
    <nav
      aria-label="Navegação principal"
      className="flex shrink-0 border-t border-neutral-800 bg-neutral-950"
    >
      {tabsFor(role).map((t) => {
        const active = t.id === 'agentes' ? isAgentsRoute(route) : t.id === 'ajustes' && route.startsWith('/configuracoes');
        const press = () => {
          if (t.id === 'chats') onConversations();
          else if (t.id === 'agentes') onNavigate('/agentes');
          else if (t.id === 'ajustes') onNavigate('/configuracoes');
          else onMore();
        };
        return (
          <button
            key={t.id} type="button" onClick={press} aria-current={active ? 'page' : undefined}
            className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${active ? 'text-orange-400' : 'text-neutral-500'}`}
          >
            <span className="flex items-center gap-1"><Icon name={t.icon} size={20} />{t.id === 'agentes' && pending > 0 && <Badge tone="orange">{pending}</Badge>}</span>
            {t.label}
          </button>
        );
      })}
    </nav>
  );
}
