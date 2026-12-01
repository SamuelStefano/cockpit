import type { NavRole } from '../../components/chrome/nav-routes';
import { ExploreCard } from './ExploreCard';
import { exploreItemsFor } from './explore-items';

interface ExplorarProps {
  role: NavRole;
  onOpen: (path: string) => void;
}

export function Explorar({ role, onOpen }: ExplorarProps) {
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-350 flex-col gap-5 p-4 lg:p-7">
        <p className="text-[14px] text-neutral-400">O que não é o dia a dia mora aqui.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {exploreItemsFor(role).map((item) => <ExploreCard key={item.id} item={item} onOpen={onOpen} />)}
        </div>
      </div>
    </div>
  );
}
