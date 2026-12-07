import { RiskBadge, tokens } from '../../components/primitives';
import type { SkillMeta, TeamBot } from '../../../shared/protocol';
import { risksOf, sourceLabel, sourceOf } from '../../lib/skill-view';
import { UsedByStack } from './UsedByStack';

interface Props { s: SkillMeta; bots: TeamBot[]; onOpen: (id: string) => void }

export function SkillRow({ s, bots, onOpen }: Props) {
  return (
    <button type="button" onClick={() => onOpen(s.id)}
      className={`flex min-h-28 w-full flex-col gap-3 rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 text-left transition-colors hover:border-neutral-700 hover:bg-neutral-800/60 ${tokens.focusRing}`}>
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-medium text-neutral-100">{s.name}</span>
        <small className="mt-1 line-clamp-2 block text-[13px] leading-snug text-neutral-400">{s.description || '—'}</small>
      </span>
      <span className="mt-auto flex w-full items-center gap-3">
        <span className="flex min-w-0 flex-1 items-center"><UsedByStack ids={s.usedBy ?? []} bots={bots} /></span>
        <span className="flex shrink-0 gap-1">{risksOf(s).map((r) => <RiskBadge key={r} risk={r} />)}</span>
        <span className="max-w-28 shrink-0 truncate text-[13px] text-neutral-500">{sourceLabel(sourceOf(s))}</span>
      </span>
    </button>
  );
}
