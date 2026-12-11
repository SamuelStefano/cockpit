import { useState } from 'react';
import { Button, Input } from '../../components/primitives';
import type { TeamPendingQuestion } from '../../../shared/protocol';

export function RondaAnswer({ question, onAnswer }: { question: TeamPendingQuestion; onAnswer: (text: string) => void }) {
  const [text, setText] = useState('');
  const q = question.questions[0];
  if (!q) return null;
  return (
    <div className="mt-1.5 space-y-1.5">
      <p className="text-neutral-300">{q.question}</p>
      {q.options.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {q.options.map((o) => <Button key={o.label} size="xs" variant="outline" className="pointer-coarse:min-h-11" onClick={() => onAnswer(o.label)}>{o.label}</Button>)}
        </div>
      )}
      <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAnswer(text.trim()); }}>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Outra resposta" aria-label="Responder" maxLength={2000} />
        <Button size="xs" type="submit" className="pointer-coarse:min-h-11" disabled={!text.trim()}>Enviar</Button>
      </form>
    </div>
  );
}
