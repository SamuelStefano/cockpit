import type { PrSummary } from '../../../shared/prs';
import { Badge } from '../../components/primitives/Badge';
import { PrBadges } from './PrBadges';
import { relativeTime, repoName } from './prs-view';

interface PrRowProps { pr: PrSummary; active: boolean; onSelect: (url: string) => void; hideRepo?: boolean; tag?: string; stateChip?: boolean }

export function PrRow({ pr, active, onSelect, hideRepo = false, tag, stateChip = false }: PrRowProps) {
  const when = relativeTime(pr.mergedAt ?? pr.updatedAt);
  return (
    <button
      type="button" onClick={() => onSelect(pr.url)} aria-current={active}
      className={`block min-h-12 w-full rounded-2xl border px-3 py-2.5 text-left transition ${
        active ? 'border-orange-500/40 bg-orange-500/6' : 'border-neutral-800 bg-neutral-900/60 hover:border-neutral-700'}`}
    >
      <span className={`text-[14px] font-medium text-neutral-100 ${stateChip ? 'line-clamp-2 break-words' : 'block truncate'}`}>{pr.title}</span>
      <span className="mt-0.5 block truncate font-mono text-[12px] text-neutral-500">
        #{pr.number}{!hideRepo && ` · ${repoName(pr.repo)}`} · {pr.state === 'merged' ? `mergeada ${when}` : pr.state === 'closed' ? `fechada ${when}` : when}{tag && !stateChip && ` · ${tag}`}
      </span>
      <span className="mt-1.5 flex flex-wrap items-center gap-1">
        {stateChip && pr.state === 'merged' && <Badge tone="purple">Mergeada</Badge>}
        {stateChip && tag && <Badge>{tag}</Badge>}
        <PrBadges pr={pr} />
        <span className="ml-auto font-mono text-[12px]">
          <span className="text-green-400">+{pr.additions}</span> <span className="text-red-400">−{pr.deletions}</span>
        </span>
      </span>
    </button>
  );
}
