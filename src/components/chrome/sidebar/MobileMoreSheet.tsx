import { BottomSheet } from '../../primitives/Sheet';
import { ProfileMenu } from '../../ProfileMenu';
import type { ConnState } from '../../primitives';
import type { Route } from '../../../useRoute';
import type { NavRole } from '../nav-routes';
import { sidebarNav } from './sidebar-nav';
import type { AccountProps } from './SidebarFooter';

interface MobileMoreSheetProps {
  role: NavRole;
  route: Route;
  conn: ConnState;
  account: AccountProps;
  onNavigate: (to: Route) => void;
  onClose: () => void;
}

// The phone's "Mais" tab: the account menu (what does not fit the tabs).
export function MobileMoreSheet({ role, route, conn, account, onNavigate, onClose }: MobileMoreSheetProps) {
  return (
    <BottomSheet
      onClose={onClose} label="Mais"
      content={
        <ProfileMenu {...account} conn={conn} role={role} placement="down-end" variant="row" routes={sidebarNav(role)} route={route} nav={(to) => { onClose(); onNavigate(to); }} />
      }
    />
  );
}
