import { useState } from 'react';
import { Button, Icon } from '../../components/primitives';
import type { TeamPendingQuestion } from '../../../shared/protocol';
import { meetingFromItem, type RondaRow } from './world/ronda-view';
import { isPastOption, RondaAnswer } from './RondaAnswer';
import { tokens } from '../../components/primitives/tokens';
import { RondaAssign } from './RondaAssign';
import { pastDates as pastDatesIn, pastDatesInQuestions } from '../../../shared/past-dates';

export interface RondaActions {
  bots: readonly { id: string; name: string }[];
  questions: readonly TeamPendingQuestion[];
  // false means the answer never left this device.
  onAnswer?: (botId: string, text: string) => boolean | void;
  onOpenTask?: (taskId: string) => void;
  onResume?: () => void;
  onResend?: (msgId: string, confirmed?: boolean) => void;
  onAssign?: (taskId: string, botId: string) => void;
  onConvene?: (draft: { participants: string[]; question: string }, onStarted: () => void) => void;
}

export function RondaRowCard({ row, actions, onDone, highlighted = false }: { row: RondaRow; actions: RondaActions; onDone: () => void; highlighted?: boolean }) {
  const { item } = row;
  const question = item.kind === 'question' ? actions.questions.find((q) => q.botId === item.agentId) : undefined;
  const now = Date.now();
  const first = question?.questions[0];
  // Dates on a disabled chip are already flagged there; the note covers the rest.
  const onChips = new Set(question && actions.onAnswer ? (first?.options ?? []).filter((o) => isPastOption(o, question.at, now)).flatMap((o) => [o.label, o.description].flatMap((t) => (t ? pastDatesIn(t, question.at, now) : []))) : []);
  const pastDates = question ? pastDatesInQuestions(question.questions, question.at, now).filter((d) => !onChips.has(d)) : [];
  const meta = (row.name ? [row.name, row.age, row.detail] : [row.detail, row.age]).filter(Boolean).join(' · ');
  const openTask = item.kind === 'task' && actions.onOpenTask ? () => actions.onOpenTask?.(item.taskId) : undefined;
  const heading = item.kind === 'question' ? (
    <>
      <p className="text-[15px] font-semibold leading-snug text-neutral-100">{first?.question ?? row.title}</p>
      <div className="mt-0.5 text-xs text-neutral-400">{meta}</div>
    </>
  ) : (
    <>
      <div className="truncate font-medium">{row.title}</div>
      <div className="text-neutral-400">{meta}</div>
    </>
  );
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
        {openTask ? (
          <button type="button" onClick={openTask} className={`flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-md text-left ${tokens.focusRing}`}>
            <span className="min-w-0">{heading}</span>
            <Icon name="chevronRight" size={16} className="shrink-0 text-neutral-400" />
          </button>
        ) : <div className="min-w-0">{heading}</div>}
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
        <RondaAnswer question={question} onAnswer={(text) => {
          const sent = actions.onAnswer?.(item.agentId, text);
          if (sent !== false) onDone();
          return sent;
        }} />
      )}
      {row.action === 'assign' && item.kind === 'task' && actions.onAssign && (
        <RondaAssign bots={actions.bots} onAssign={(botId) => { actions.onAssign?.(item.taskId, botId); onDone(); }} />
      )}
    </li>
  );
}
