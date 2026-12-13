import { mergeBlocker, type PrDetail, type PrSummary } from '../../../shared/prs';
import { Badge } from '../../components/primitives/Badge';
import { Button } from '../../components/primitives/Button';
import { MergeModal } from './MergeModal';
import { usePrActions, type PrActionDeps } from './usePrActions';
import { useMergeFlow } from './useMergeFlow';

// `sendTo`: the chat that gets the fix-CI prompt, even where its own link is hidden.
interface PrActionsProps extends PrActionDeps { pr: PrSummary; detail: PrDetail | null; canMerge: boolean; sendTo?: string; ciFirst?: boolean }

export function PrActions({ pr, detail, canMerge, sendTo, ciFirst = false, ...deps }: PrActionsProps) {
  const actions = usePrActions(sendTo ? { ...pr, sessionId: sendTo } : pr, detail, deps);
  const flow = useMergeFlow(pr);
  const blocker = mergeBlocker(pr);
  const open = pr.state === 'open';
  const fixFirst = ciFirst && pr.checks === 'failure';
  const draftHold = ciFirst && pr.isDraft;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {open && canMerge && fixFirst && (
          <Button size="sm" icon="wrench" onClick={actions.fixCi}>Consertar CI</Button>
        )}
        {open && canMerge && (
          <Button size="sm" variant={fixFirst || draftHold ? 'secondary' : 'primary'} icon="check" onClick={flow.start} disabled={!!blocker || draftHold} title={blocker ?? (draftHold ? 'Rascunho' : undefined)}>Mergear</Button>
        )}
        {open && canMerge && !fixFirst && pr.checks === 'failure' && (
          <Button size="sm" variant="secondary" icon="wrench" onClick={actions.fixCi}>Consertar CI</Button>
        )}
        {open && (
          <Button size="sm" variant={canMerge && !ciFirst ? 'ghost' : 'secondary'} icon="sparkles" onClick={actions.review}>Revisar com IA</Button>
        )}
        {pr.sessionId && <Button size="sm" variant="ghost" icon="message" onClick={actions.openSession}>Abrir conversa</Button>}
        {pr.state === 'merged' && <Badge tone="purple">Mergeada</Badge>}
        {pr.state === 'closed' && <Badge tone="red">Fechada</Badge>}
      </div>
      {open && canMerge && draftHold && !blocker && <p className="text-[12px] text-neutral-400">Rascunho: marque como pronta para mergear.</p>}
      {open && canMerge && blocker && <p className="text-[12px] text-red-400">{blocker}</p>}
      {canMerge && <MergeModal pr={pr} flow={flow} />}
    </div>
  );
}
