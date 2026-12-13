import type { PlannerTask } from '../../../shared/planner';
import { useTaskPrState } from '../../planner/pr-states';
import { Badge } from '../primitives';

const CHIP = {
  open: { tone: 'info', label: 'PR aberta' },
  merged: { tone: 'purple', label: 'PR mergeada' },
  closed: { tone: 'neutral', label: 'PR fechada' },
} as const;

export function TaskPrChip({ task, onComplete }: { task: PlannerTask; onComplete?: () => void }) {
  const state = useTaskPrState(task);
  if (!state) return null;
  return (
    <span className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Badge tone={CHIP[state].tone}>{CHIP[state].label}</Badge>
      {state === 'merged' && task.column !== 'done' && onComplete && (
        <Badge tone="orange" title="Mover para concluídas" onClick={onComplete} className="relative after:absolute after:-inset-x-1 after:-inset-y-3">Concluir?</Badge>
      )}
    </span>
  );
}
