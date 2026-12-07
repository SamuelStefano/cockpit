import { useState } from 'react';
import { Badge } from '../../components/primitives/Badge';
import { Button } from '../../components/primitives/Button';
import { Icon } from '../../components/primitives/Icon';
import { Segmented } from '../../components/primitives/Segmented';
import { Skeleton } from '../../components/primitives/Skeleton';
import type { DetailEntry } from './prs-bus';
import { EdgeScroll } from './EdgeScroll';
import { PrActions } from './PrActions';
import { PrBadges } from './PrBadges';
import { PrChecksTab } from './PrChecksTab';
import { PrCommitsTab } from './PrCommitsTab';
import { PrConversationTab } from './PrConversationTab';
import { PrDiffTab } from './PrDiffTab';
import { PrSummaryTab } from './PrSummaryTab';
import { detailTabs, type DetailTab } from './prs-view';
import type { PrActionDeps } from './usePrActions';
import type { PrSummary } from '../../../shared/prs';

interface PrDetailPanelProps extends PrActionDeps {
  pr: PrSummary;
  entry?: DetailEntry;
  canMerge: boolean;
  onRetry: () => void;
  // The chat panel already is that conversation: no button back to itself.
  hideSessionLink?: boolean;
  wrapPaths?: boolean;
  ciFirst?: boolean;
}

const FAIL_MARK = ' ✕';
const chatTabs = (items: ReturnType<typeof detailTabs>) => items.map((it) => (
  it.label.endsWith(FAIL_MARK) ? { ...it, label: <>{it.label.slice(0, -FAIL_MARK.length)} <span className="text-red-400">✕</span></> } : it
));

export function PrDetailPanel({ pr, entry, canMerge, onRetry, hideSessionLink = false, wrapPaths = false, ciFirst = false, ...deps }: PrDetailPanelProps) {
  const [tab, setTab] = useState<DetailTab>('code');
  const detail = entry?.detail ?? null;
  const loading = !detail && !entry?.error;
  return (
    <div className={`space-y-4 p-4 sm:p-5 ${wrapPaths ? 'min-w-0 break-words' : ''}`}>
      <header className="space-y-2">
        <h2 className="text-[18px] font-semibold leading-snug text-neutral-100">{pr.title}</h2>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[12px] text-neutral-500">
          {wrapPaths
            ? <span className="flex items-center gap-1.5 whitespace-nowrap"><Badge href={pr.url} tone="orange">{pr.repo}#{pr.number}</Badge><span>· {pr.author}</span></span>
            : <Badge href={pr.url} tone="orange">{pr.repo}#{pr.number}</Badge>}
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate rounded-md bg-neutral-900 px-1.5 py-0.5 text-neutral-300">{pr.headRef}</span>
            <Icon name="chevronRight" size={12} className="shrink-0" />
            <span className="truncate rounded-md bg-neutral-900 px-1.5 py-0.5">{pr.baseRef}</span>
          </span>
          {!wrapPaths && <span>{pr.author}</span>}
        </p>
        <div className="flex flex-wrap gap-1"><PrBadges pr={pr} /></div>
      </header>
      <PrActions pr={hideSessionLink ? { ...pr, sessionId: undefined } : pr} sendTo={pr.sessionId} detail={detail} canMerge={canMerge} ciFirst={ciFirst} {...deps} />
      {wrapPaths
        ? <EdgeScroll className="scroll-thin overflow-x-auto" fadeFrom="from-neutral-950"><Segmented items={chatTabs(detailTabs(pr, detail))} value={tab} onChange={setTab} label="Seções da PR" className="min-w-max [&_[role=radio]]:pointer-coarse:min-h-11 [&_[role=radio]]:whitespace-nowrap [&_[role=radio]]:px-3" /></EdgeScroll>
        : <Segmented items={detailTabs(pr, detail)} value={tab} onChange={setTab} label="Seções da PR" />}
      {entry?.error && !detail && tab !== 'code' && (
        <div className="flex items-center gap-2 text-[13px] text-red-400">
          <span>{entry.error}</span>
          <Button variant="ghost" size="xs" onClick={onRetry}>Tentar de novo</Button>
        </div>
      )}
      {tab === 'code' && <PrDiffTab pr={pr} detail={detail} wrapPaths={wrapPaths} />}
      {tab === 'summary' && <PrSummaryTab pr={pr} body={detail?.body} />}
      {tab !== 'code' && tab !== 'summary' && loading && <Skeleton className="h-24 w-full" />}
      {tab === 'commits' && detail && <PrCommitsTab pr={pr} detail={detail} />}
      {tab === 'checks' && detail && <PrChecksTab detail={detail} />}
      {tab === 'conversation' && detail && <PrConversationTab detail={detail} />}
    </div>
  );
}
