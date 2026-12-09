import { ProfileMenu } from '../../ProfileMenu';
import type { ConnState } from '../../primitives';
import type { Route } from '../../../useRoute';
import type { NavRole } from '../nav-routes';
import type { AccountProps } from '../sidebar/SidebarFooter';
import { canOpenSettings, isAgentsRoute, isVilaRoute, sidebarNav } from '../sidebar/sidebar-nav';
import { isLibraryRoute } from '../library/library-tabs';
import { canOpen } from './rail-order';
import { RailNavButton } from './RailNavButton';

export interface RailBottomProps {
  role: NavRole;
  route: Route;
  nav: (to: Route) => void;
  navCounts?: Partial<Record<Route, number>>;
  pendingCount: number;
  account: AccountProps;
  conn: ConnState;
}

export function RailBottom({ role, route, nav, navCounts, pendingCount, account, conn }: RailBottomProps) {
  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      {canOpen(role, '/equipe/mundo') && <RailNavButton icon="globe" label="Vila" active={isVilaRoute(route)} onClick={() => nav('/equipe/mundo')} />}
      {canOpen(role, '/agentes') && <RailNavButton icon="users" label="Agentes" active={isAgentsRoute(route) && !isVilaRoute(route)} count={pendingCount} onClick={() => nav('/agentes')} />}
      {canOpen(role, '/biblioteca') && <RailNavButton icon="book" label="Biblioteca" active={isLibraryRoute(route)} onClick={() => nav('/biblioteca')} />}
      {canOpenSettings(role) && <RailNavButton icon="sliders" label="Ajustes" ariaLabel="Configurações" active={route.startsWith('/configuracoes')} onClick={() => nav('/configuracoes')} />}
      <div className="mt-1.5">
        <ProfileMenu {...account} conn={conn} role={role} placement="up-start" variant="rail" routes={sidebarNav(role)} route={route} nav={nav} counts={navCounts} />
      </div>
    </div>
  );
}
