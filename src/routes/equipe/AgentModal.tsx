import { useEffect, useRef } from 'react';
import type { TeamBot } from '../../../shared/protocol';
import type { WatchItem } from '../../../shared/team-watch';
import { Modal } from '../../components/primitives/Modal';
import { EmptyState } from '../../components/primitives/EmptyState';
import { Badge } from '../../components/primitives/Badge';
import { Button } from '../../components/primitives/Button';
import type { WatchView } from './world/watch-state';

interface AgentModalProps {
  bot: TeamBot;
  watch: WatchView;
  onClose: () => void;
  onOpenFiles?: () => void;
}

function Item({ item }: { item: WatchItem }) {
  if (item.kind === 'command') {
    return (
      <li className="flex items-start gap-2 rounded-lg border border-neutral-800 bg-black/40 px-3 py-2 font-mono text-[12px] text-neutral-200">
        <span className="select-none text-orange-400">$</span>
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">{item.command}</span>
        <Badge tone={item.status === 'error' ? 'red' : item.status === 'done' ? 'green' : 'neutral'}>{item.status === 'running' ? 'rodando' : item.exit !== undefined ? `exit ${item.exit}` : item.status === 'error' ? 'erro' : 'ok'}</Badge>
      </li>
    );
  }
  if (item.kind === 'thinking') {
    return <li className="whitespace-pre-wrap rounded-lg border border-dashed border-neutral-700 px-3 py-2 text-[12px] italic text-neutral-500">{item.text}</li>;
  }
  const mine = item.role === 'user';
  return (
    <li className={`flex ${mine ? 'justify-end' : ''}`}>
      <p className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-[13px] ${mine ? 'bg-orange-500/15 text-orange-100' : 'bg-neutral-800 text-neutral-100'}`}>{item.text}</p>
    </li>
  );
}

export function AgentModal({ bot, watch, onClose, onOpenFiles }: AgentModalProps) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [watch.items]);
  const body = (() => {
    if (watch.status === 'loading' || watch.status === 'idle') return <p role="status" className="p-6 text-center text-[13px] text-neutral-500">Carregando a sessão...</p>;
    if (watch.status === 'error') return <EmptyState size="sm" icon="alertTriangle" title="Não deu pra ler" description={watch.message ?? 'Tente abrir de novo.'} />;
    if (watch.status === 'no-session') return <EmptyState size="sm" icon="message" title="Sem sessão" description="Este bot ainda não começou uma sessão." />;
    if (watch.items.length === 0) return <EmptyState size="sm" icon="message" title="Nada ainda" description="Quando o bot falar ou rodar comandos, aparece aqui." />;
    return <ul className="flex flex-col gap-2">{watch.items.map((it) => <Item key={it.id} item={it} />)}</ul>;
  })();
  return (
    <Modal open onClose={onClose} title={`${bot.name} ao vivo`} label={`Sessão de ${bot.name}`} maxWidth="max-w-2xl" fill footer={onOpenFiles && <Button variant="secondary" size="sm" icon="file" onClick={onOpenFiles}>Arquivos do agente</Button>}>
      <div ref={scroller} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-3" aria-live="polite">{body}</div>
      {watch.message && watch.status === 'ready' && <p role="alert" className="border-t border-neutral-800 px-4 py-2 text-[12px] text-red-300">{watch.message}</p>}
    </Modal>
  );
}
