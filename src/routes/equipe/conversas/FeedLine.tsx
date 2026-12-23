import { Badge, Button } from '../../../components/primitives';
import { Mascot } from '../../../components/team/Mascot';
import type { TeamBot } from '../../../../shared/protocol';
import type { TeamMessage } from '../../../../shared/team-messages';
import { brtClock, brtDay, isLongText, plainReason } from './thread-feed';

interface FeedLineProps {
  m: TeamMessage;
  byId: Map<string, TeamBot>;
  nameOf: (id: string) => string;
  showDay: boolean;
  sameSender: boolean;
  expanded: boolean;
  onToggle: (id: string) => void;
}

export function FeedLine({ m, byId, nameOf, showDay, sameSender, expanded, onToggle }: FeedLineProps) {
  const sender = byId.get(m.from);
  const long = isLongText(m.text);
  const reason = plainReason(m);
  return (
    <li data-msg={m.id} className="min-w-0 px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px]">
        {sameSender ? <span className="sr-only">{nameOf(m.from)} para {nameOf(m.to)}</span> : (
          <>
            {sender ? <Mascot mascot={sender.mascot} size={14} name={sender.name} /> : null}
            <span className="truncate font-medium" style={{ color: sender?.mascot.color }}>{nameOf(m.from)}</span>
            <span className="text-neutral-600" aria-label="para">→</span>
            <span className="truncate text-neutral-300">{nameOf(m.to)}</span>
          </>
        )}
        <time className="tabular-nums text-neutral-600" dateTime={new Date(m.ts).toISOString()}>{showDay ? `${brtDay(m.ts)} ` : ''}{brtClock(m.ts)}</time>
        {m.status === 'blocked' && <Badge tone="red" className="ml-auto">bloqueada</Badge>}
        {m.status === 'queued' && <Badge tone="yellow" className="ml-auto">na fila</Badge>}
        {m.status === 'failed' && <Badge tone="red" className="ml-auto">não entregue</Badge>}
        {m.status === 'delivered' && m.deferred && <Badge tone="yellow" className="ml-auto">adiada</Badge>}
      </div>
      <p className={`mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-snug text-neutral-300 ${long && !expanded ? 'line-clamp-3' : ''}`}>{m.text}</p>
      {reason && <p className="mt-0.5 break-words text-[12px] text-neutral-500">{reason}</p>}
      {long && (
        <Button variant="ghost" size="xs" onClick={() => onToggle(m.id)} aria-expanded={expanded} className="mt-0.5 -ml-2.5 text-orange-300 pointer-coarse:h-11">
          {expanded ? 'ver menos' : 'ver mais'}
        </Button>
      )}
    </li>
  );
}
