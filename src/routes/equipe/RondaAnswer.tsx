import { useState } from 'react';
import { Button, Input } from '../../components/primitives';
import { tokens } from '../../components/primitives/tokens';
import { hasUpcomingDate, isOnlyDates, pastDates } from '../../../shared/past-dates';
import type { TeamPendingQuestion } from '../../../shared/protocol';

export type SendAnswer = (text: string) => boolean | void;

export function isPastOption(option: { label: string; description?: string }, writtenAt: number, now: number): boolean {
  if (!isOnlyDates(option.label) || pastDates(option.label, writtenAt, now).length === 0) return false;
  return ![option.label, option.description].some((t) => !!t && hasUpcomingDate(t, writtenAt, now));
}

export function RondaAnswer({ question, onAnswer }: { question: TeamPendingQuestion; onAnswer: SendAnswer }) {
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);
  // True while the box holds an option we put there, which the next tap may replace.
  const [filled, setFilled] = useState(false);
  const [retry, setRetry] = useState(true);
  const q = question.questions[0];
  if (!q) return null;
  const now = Date.now();
  const send = (value: string) => {
    if (onAnswer(value) !== false) return setFailed(false);
    const keepTyped = !filled && !!text.trim() && text.trim() !== value;
    if (!keepTyped && text.trim() !== value) {
      setText(value);
      setFilled(true);
    }
    setRetry(!keepTyped);
    setFailed(true);
  };
  return (
    <div className="mt-3.5 space-y-3.5">
      {q.options.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-3.5">
          {q.options.map((o) => {
            const past = isPastOption(o, question.at, now);
            return (
              <span key={o.label} className="inline-flex max-w-full items-center gap-1.5">
                <Button size="xs" variant="outline" className={`${tokens.buttonTouch} ${past ? 'line-through disabled:opacity-45!' : ''}`} disabled={past} onClick={() => send(o.label)}>{o.label}</Button>
                {past && <span className="text-xs text-neutral-400">já passou</span>}
              </span>
            );
          })}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text.trim()); }}>
        <div className="flex items-center gap-2">
          <Input value={text} onChange={(e) => { setText(e.target.value); setFailed(false); setFilled(false); }} placeholder="Outra resposta" aria-label="Responder" maxLength={2000} className="placeholder:text-neutral-400!" />
          <Button size="xs" type="submit" className={tokens.buttonTouch} disabled={!text.trim()}>{failed && retry ? 'Tentar de novo' : 'Enviar'}</Button>
        </div>
        {failed && <p role="alert" className="mt-2 text-xs text-red-400">Não foi enviado. Sem conexão.</p>}
      </form>
    </div>
  );
}
