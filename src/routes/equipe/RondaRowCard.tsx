import { useState } from 'react';
import { Button } from '../../components/primitives';
import type { TeamPendingQuestion } from '../../../shared/protocol';
import { meetingFromItem, type RondaRow } from './world/ronda-view';
import { RondaAnswer } from './RondaAnswer';
import { RondaAssign } from './RondaAssign';
import { pastDatesInQuestions } from '../../../shared/past-dates';

export interface RondaActions {
  bots: readonly { id: string; name: string }[];
  questions: readonly TeamPendingQuestion[];
  onAnswer?: (botId: string, text: string) => void;
  onResume?: () => void;
  onResend?: (msgId: string, confirmed?: boolean) => void;
  onAssign?: (taskId: string, botId: string) => void;
  onConvene?: (draft: { participants: string[]; question: string }, onStarted: () => void) => void;
}

export function RondaRowCard({ row, actions, onDone, highlighted = false }: { row: RondaRow; actions: RondaActions; onDone: () => void; highlighted?: boolean }) {
  const { item } = row;
  const question = item.kind === 'question' ? actions.questions.find((q) => q.botId === item.agentId) : undefined;
  const pastDates = question ? pastDatesInQuestions(question.questions, question.at, Date.now()) : [];
  const tone = highlighted ? 'bg-emerald-500/15 ring-1 ring-emerald-400/60' : item.kind === 'question' ? 'bg-amber-500/10 ring-1 ring-amber-400/50' : 'bg-white/5';
  const [confirming, setConfirming] = useState(false);
  const release = (msgId: string, masked?: boolean) => {
    if (masked && !confirming) return setConfirming(true);
    actions.onResend?.(msgId, masked);
    onDone();
  };
  return (
    <li className={`rounded-md px-2 py-1.5 ${tone}`} data-ronda-kind={item.kind} data-ronda-key={item.key} data-highlighted={highlighted ? '1' : undefined}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium">{row.title}</div>
          <div className="text-neutral-400">{row.detail} · {row.age}</div>
        </div>
        {actions.onConvene && (
          <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" onClick={() => { actions.onConvene?.(meetingFromItem(item, row.title), onDone); }}>Convocar reunião</Button>
        )}
        {row.action === 'resend' && item.kind === 'hop' && actions.onResend && (
          <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" onClick={() => release(item.msgId, item.masked)}>{confirming ? 'Liberar o original' : 'Liberar'}</Button>
        )}
        {row.action === 'resume' && actions.onResume && (
          <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" onClick={() => { actions.onResume?.(); onDone(); }}>Retomar</Button>
        )}
      </div>
      {pastDates.length > 0 && (
        <p className="mt-1 text-orange-300" data-past-date="1">
          {pastDates.length === 1 ? 'Cita uma data que já passou' : 'Cita datas que já passaram'}: {pastDates.join(', ')}
        </p>
      )}
      {confirming && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p role="alert" className="text-orange-300">O recado tem um possível segredo. Ele vai como foi escrito, sem máscara.</p>
          <Button size="xs" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => setConfirming(false)}>Cancelar</Button>
        </div>
      )}
      {row.action === 'answer' && item.kind === 'question' && question && actions.onAnswer && (
        <RondaAnswer question={question} onAnswer={(text) => { actions.onAnswer?.(item.agentId, text); onDone(); }} />
      )}
      {row.action === 'assign' && item.kind === 'task' && actions.onAssign && (
        <RondaAssign bots={actions.bots} onAssign={(botId) => { actions.onAssign?.(item.taskId, botId); onDone(); }} />
      )}
    </li>
  );
}
