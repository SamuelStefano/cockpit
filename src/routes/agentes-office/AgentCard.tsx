import type { ReactNode } from 'react';
import { Avatar, Badge, Button, tokens } from '../../components/primitives';
import type { BotView } from '../equipe/team-view';
import { AGENT_STATUS, agentActivity } from './agent-list';

interface AgentCardProps {
  view: BotView;
  isLeader: boolean;
  onChat: (id: string) => void;
  onWorkspace: (id: string) => void;
  onProfile: (id: string) => void;
  menu?: ReactNode;
}

const touch = 'pointer-coarse:min-h-11';

export function AgentCard({ view, isLeader, onChat, onWorkspace, onProfile, menu }: AgentCardProps) {
  const { bot, state } = view;
  const status = AGENT_STATUS[state];
  return (
    <article className="relative flex min-w-0 flex-col gap-3 rounded-xl border border-neutral-800 bg-neutral-900/70 p-3.5 transition hover:border-neutral-700 hover:bg-neutral-800/60 has-focus-visible:border-orange-500/60">
      <div className="flex items-start gap-2">
        <button
          type="button" onClick={() => onProfile(bot.id)} aria-label={`Perfil de ${bot.name}`}
          className={`flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-lg text-left after:absolute after:inset-0 after:rounded-xl after:content-[''] ${tokens.focusRing}`}
        >
          <Avatar name={bot.name} color={bot.mascot.color} size={48} status={status.avatar} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[15px] font-semibold text-neutral-50">{bot.name}</span>
              {isLeader && <Badge tone="orange">chefe</Badge>}
            </span>
            {bot.label && <span className="truncate text-[13px] text-(--text-strong)">{bot.label}</span>}
          </span>
        </button>
        {menu && <div className="relative z-10 shrink-0">{menu}</div>}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <Badge tone={status.tone} dot className="w-fit">{status.label}</Badge>
        <span className="truncate text-[12px] text-(--text-muted)">{agentActivity(view)}</span>
      </div>
      <div className="relative z-10 mt-auto flex items-center gap-2">
        <Button variant="primary" size="sm" className={`flex-1 ${touch}`} onClick={() => onChat(bot.id)} aria-label={`Chat com ${bot.name}`}>Chat</Button>
        <Button variant="secondary" size="sm" icon="layers" className={`flex-1 ${touch}`} onClick={() => onWorkspace(bot.id)} aria-label={`Workspace de ${bot.name}`}>Workspace</Button>
      </div>
    </article>
  );
}
