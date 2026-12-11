import { Button } from '../../components/primitives';
import type { TeamPendingQuestion } from '../../../shared/protocol';
import { meetingFromItem, type RondaRow } from './world/ronda-view';
import { RondaAnswer } from './RondaAnswer';
import { RondaAssign } from './RondaAssign';

export interface RondaActions {
  bots: readonly { id: string; name: string }[];
  questions: readonly TeamPendingQuestion[];
  onAnswer?: (botId: string, text: string) => void;
  onResume?: () => void;
  onResend?: (msgId: string) => void;
  onAssign?: (taskId: string, botId: string) => void;
  onConvene?: (draft: { participants: string[]; question: string }, onStarted: () => void) => void;
}

export function RondaRowCard({ row, actions, onDone, highlighted = false }: { row: RondaRow; actions: RondaActions; onDone: () => void; highlighted?: boolean }) {
  const { item } = row;
  const question = item.kind === 'question' ? actions.questions.find((q) => q.botId === item.agentId) : undefined;
  return (
    <li className={`rounded-md px-2 py-1.5 ${highlighted ? 'bg-emerald-500/15 ring-1 ring-emerald-400/60' : 'bg-white/5'}`} data-ronda-kind={item.kind} data-ronda-key={item.key} data-highlighted={highlighted ? '1' : undefined}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium">{row.title}</div>
          <div className="text-neutral-400">{row.detail} · {row.age}</div>
        </div>
        {actions.onConvene && (
          <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" onClick={() => { actions.onConvene?.(meetingFromItem(item, row.title), onDone); }}>Convocar reunião</Button>
        )}
        {row.action === 'resend' && item.kind === 'hop' && actions.onResend && (
          <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" onClick={() => { actions.onResend?.(item.msgId); onDone(); }}>Liberar</Button>
        )}
        {row.action === 'resume' && actions.onResume && (
          <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" onClick={() => { actions.onResume?.(); onDone(); }}>Retomar</Button>
        )}
      </div>
      {row.action === 'answer' && item.kind === 'question' && question && actions.onAnswer && (
        <RondaAnswer question={question} onAnswer={(text) => { actions.onAnswer?.(item.agentId, text); onDone(); }} />
      )}
      {row.action === 'assign' && item.kind === 'task' && actions.onAssign && (
        <RondaAssign bots={actions.bots} onAssign={(botId) => { actions.onAssign?.(item.taskId, botId); onDone(); }} />
      )}
    </li>
  );
}
