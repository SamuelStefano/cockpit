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
  onConvene?: (draft: { participants: string[]; question: string }) => void;
}

export function RondaRowCard({ row, actions, onDone }: { row: RondaRow; actions: RondaActions; onDone: () => void }) {
  const { item } = row;
  const question = item.kind === 'question' ? actions.questions.find((q) => q.botId === item.agentId) : undefined;
  return (
    <li className="rounded-md bg-white/5 px-2 py-1.5" data-ronda-kind={item.kind}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium">{row.title}</div>
          <div className="text-neutral-400">{row.detail} · {row.age}</div>
        </div>
        {actions.onConvene && (
          <Button size="xs" variant="secondary" onClick={() => { actions.onConvene?.(meetingFromItem(item, row.title)); onDone(); }}>Convocar reunião</Button>
        )}
        {row.action === 'resend' && item.kind === 'hop' && actions.onResend && (
          <Button size="xs" variant="secondary" onClick={() => { actions.onResend?.(item.msgId); onDone(); }}>Liberar</Button>
        )}
        {row.action === 'resume' && actions.onResume && (
          <Button size="xs" variant="secondary" onClick={() => { actions.onResume?.(); onDone(); }}>Retomar</Button>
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
