import { navFor, type NavItem, type NavRole } from '../nav-routes';

// The sidebar lists the entries NAV flags as `side`; navFor decides what a role may open.
export function sidebarNav(role: NavRole): NavItem[] {
  return navFor(role).filter((i) => i.side && (!i.sideRoot || role === 'root'));
}

export const canOpenSettings = (role: NavRole): boolean => navFor(role).some((i) => i.to === '/configuracoes');

// Equipe was folded into Agentes: both URL trees light the same entry.
export const isVilaRoute = (route: string): boolean => route === '/equipe/mundo';
export const isAgentsRoute = (route: string): boolean => route.startsWith('/agentes') || route.startsWith('/equipe');
