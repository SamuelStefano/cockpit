import type { ReactNode } from 'react';
import { Tabs } from '../../primitives/Tabs';
import { navigateTo } from '../../../lib/route-nav';
import type { Route } from '../../../useRoute';
import type { NavRole } from '../nav-routes';
import { libraryTabsFor, type LibraryTabId } from './library-tabs';

interface Props {
  role: NavRole;
  active: LibraryTabId;
  actions?: ReactNode;
  onSelect?: (route: Route) => void;
}

export function LibraryTabs({ role, active, actions, onSelect = navigateTo }: Props) {
  const tabs = libraryTabsFor(role);
  if (!tabs.length) return null;
  return (
    <div className="flex min-h-14 shrink-0 items-center gap-6 border-b border-neutral-800/80 px-4 max-lg:flex-wrap max-lg:gap-x-0 lg:px-7">
      <h2 className="font-display text-[19px] font-bold text-neutral-50 max-lg:hidden">Biblioteca</h2>
      <Tabs
        className="min-w-0 flex-1 border-0 max-lg:basis-full" items={tabs.map((t) => ({ id: t.id, label: t.label }))} active={active}
        onChange={(id) => onSelect(tabs.find((t) => t.id === id)!.route)}
      />
      {actions && <div className="flex shrink-0 items-center gap-1.5 max-lg:w-full max-lg:justify-between max-lg:pb-2">{actions}</div>}
    </div>
  );
}
