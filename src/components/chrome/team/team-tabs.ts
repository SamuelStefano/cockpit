import type { Route } from '../../../useRoute';
import { navFor, type NavRole } from '../nav-routes';

export type TeamTabId = 'agentes' | 'pedidos' | 'rotinas' | 'memoria' | 'loja' | 'mundo' | 'conversas';

export interface TeamTabDef {
  id: TeamTabId;
  label: string;
  route: Route;
}

const ALL: TeamTabDef[] = [
  { id: 'agentes', label: 'Agentes', route: '/agentes' },
  { id: 'pedidos', label: 'Pedidos', route: '/equipe' },
  { id: 'rotinas', label: 'Rotinas', route: '/equipe/rotinas' },
  { id: 'memoria', label: 'Memória', route: '/equipe/memoria' },
  { id: 'loja', label: 'Loja', route: '/agentes/loja' },
  { id: 'mundo', label: 'Vila', route: '/equipe/mundo' },
  { id: 'conversas', label: 'Conversas', route: '/equipe/conversas' },
];

export function teamTabsFor(role: NavRole): TeamTabDef[] {
  const allowed = new Set(navFor(role).map((n) => n.to));
  return ALL.filter((t) => allowed.has(t.route));
}
