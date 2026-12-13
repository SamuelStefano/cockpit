import { useState } from 'react';
import type { HeldTeamMessage } from '../../../shared/team-messages';
import type { HeldApi } from '../../cockpit/useHeldMessages';
import { Button } from '../primitives/Button';

type Props = { message: HeldTeamMessage; age: string } & Pick<HeldApi, 'onDeliver' | 'onDiscard'>;

export function HeldItem({ message: m, age, onDeliver, onDiscard }: Props) {
  const [confirming, setConfirming] = useState(false);
  const deliver = () => (m.masked && !confirming ? setConfirming(true) : (setConfirming(false), onDeliver(m.id, m.masked)));
  return (
    <li className="border-t border-orange-500/20 px-3 py-2">
      <div className="break-words text-[12px] text-(--text-weak)">Mensagem retida · {m.from} → {m.to} · {age}</div>
      <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-(--text)">{m.text}</div>
      {m.failure && <p role="alert" className="mt-1 break-words text-red-300">A entrega falhou: {m.failure}</p>}
      {confirming && <p role="alert" className="mt-1 text-orange-300">Há um possível segredo oculto aqui. {m.to} vai receber o texto original, sem máscara.</p>}
      <div className="mt-1.5 flex flex-wrap gap-2">
        <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" disabled={m.sending} onClick={deliver}>
          {m.sending ? 'Entregando…' : confirming ? 'Entregar o original' : m.failure ? 'Tentar de novo' : 'Entregar'}
        </Button>
        {confirming && <Button size="xs" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => setConfirming(false)}>Cancelar</Button>}
        {!confirming && <Button size="xs" variant="ghost" className="pointer-coarse:min-h-11" disabled={m.sending} onClick={() => onDiscard(m.id)}>Descartar</Button>}
      </div>
    </li>
  );
}
