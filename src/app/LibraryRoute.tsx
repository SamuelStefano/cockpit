import type { Route } from '../useRoute';
import { LibraryTabs } from '../components/chrome/library/LibraryTabs';
import { libraryTabOf } from '../components/chrome/library/library-tabs';
import type { NavRole } from '../components/chrome/nav-routes';
import type { useCockpit } from '../useCockpit';
import { navigateTo } from '../lib/route-nav';
import { Docs, Explorar, Skills } from './lazyRoutes';

interface Props {
  route: Route;
  role: NavRole;
  cockpit: ReturnType<typeof useCockpit>;
  connected: boolean;
  isAdmin: boolean;
  isRoot: boolean;
  skillRoute: { id: string; open: (id: string) => void };
}

// Skills, Docs and Mais share one page under the tab bar; each tab owns its scroll.
export function LibraryRoute({ route, role, cockpit: c, connected, isAdmin, isRoot, skillRoute }: Props) {
  const tab = libraryTabOf(route);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-neutral-950">
      <LibraryTabs role={role} active={tab} />
      {tab === 'skills' && (
        <Skills connected={connected} skills={c.skills} loaded={c.skillsLoaded} openSkill={c.openSkill} bots={c.bots}
          skillId={skillRoute.id} onToggleAgent={isAdmin ? c.onTeamSave : undefined} onNavigate={skillRoute.open}
          registry={c.registry} registryLoading={c.registryLoading} registryError={c.registryError} installing={c.installing}
          onSkillList={c.onSkillList} onSkillOpen={c.onSkillOpen} onSkillClose={c.onSkillClose}
          onRegistryGet={c.onRegistryGet} onRegistryInstall={c.onRegistryInstall} versions={c.versions} canRestoreVersions={isRoot} />
      )}
      {tab === 'docs' && <Docs />}
      {tab === 'mais' && <Explorar role={role === 'root' ? 'root' : 'admin'} onOpen={navigateTo} />}
    </div>
  );
}
