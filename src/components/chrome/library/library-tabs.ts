import type { Route } from '../../../useRoute';
import { navFor, type NavRole } from '../nav-routes';

export type LibraryTabId = 'skills' | 'docs' | 'mais';

export interface LibraryTabDef {
  id: LibraryTabId;
  label: string;
  route: Route;
}

const ALL: LibraryTabDef[] = [
  { id: 'skills', label: 'Skills', route: '/biblioteca' },
  { id: 'docs', label: 'Docs', route: '/biblioteca/docs' },
  { id: 'mais', label: 'Mais', route: '/biblioteca/mais' },
];

export function libraryTabsFor(role: NavRole): LibraryTabDef[] {
  const allowed = navFor(role).some((n) => n.to === '/biblioteca');
  return allowed ? ALL : [];
}

export const isLibraryRoute = (route: Route): boolean => route === '/biblioteca' || route.startsWith('/biblioteca/');

export function libraryTabOf(route: Route): LibraryTabId {
  return ALL.find((t) => t.route === route)?.id ?? 'skills';
}
