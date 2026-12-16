import { useState } from 'react';
import { Button, IconButton, Popover } from '../../primitives';

export function RotateAgentButton({ busy, onConfirm, compact = false }: { busy: boolean; onConfirm: () => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  const content = compact && busy ? (
    <p className="w-60 p-3 text-[13px] leading-snug text-(--text-body)">O agente está trabalhando. Espere ele terminar para começar uma conversa nova.</p>
  ) : (
    <div className="w-60 space-y-2.5 p-3">
      <p className="text-[13px] leading-snug text-(--text-body)">Começar do zero? A conversa atual fica no histórico. Se o agente não deixou resumo, ele não vai lembrar dela.</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="xs" className="pointer-coarse:min-h-11" onClick={() => setOpen(false)}>Cancelar</Button>
        <Button size="xs" className="pointer-coarse:min-h-11" onClick={() => { setOpen(false); onConfirm(); }}>Começar</Button>
      </div>
    </div>
  );
  return (
    <Popover open={open} onClose={() => setOpen(false)} content={content} side="bottom" align={compact ? 'end' : 'start'} label="Nova conversa do agente">
      {compact
        ? <IconButton icon="squarePen" label="Nova conversa" side="bottom" aria-haspopup="dialog" aria-expanded={open} aria-disabled={busy} onClick={toggle} className={`pointer-coarse:h-11 pointer-coarse:w-11${busy ? ' text-neutral-500' : ''}`} />
        : <Button size="sm" disabled={busy} title={busy ? 'Espere o agente terminar' : undefined} aria-haspopup="dialog" aria-expanded={open} onClick={toggle}>Nova conversa</Button>}
    </Popover>
  );
}
