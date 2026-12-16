import { useContext, useEffect, useState, type ReactNode } from 'react';
import { onUsageRequest } from './model-events';
import { IconButton, Popover } from '../primitives';
import { KanbanModal } from '../planner/KanbanModal';
import { todayPendingCount } from '../../planner/planner-logic';
import { PhoneChatChip } from './PhoneChatChip';
import { AgentSwitchSheet } from './AgentSwitchSheet';
import { ConfirmDelete } from '../sessions/ConfirmDelete';
import { ChatHeaderMenu, type PhoneItem } from './ChatHeaderMenu';
import { ChatHeaderIdentity } from './ChatHeaderIdentity';
import { useHeaderMenu } from './useHeaderMenu';
import type { Session, Message } from '../../data/types';
import { ranOnOtherModel } from '../../cockpit/session-model';
import { contextMeter, turnStatParts } from './toolbar-format';
import type { TurnStats } from '../../../shared/protocol';
import type { AgentSwitch, ChatAgentHeader, PhoneTeam } from './chat-panel-props';
import { UsageDock, UsageSheet, readUsage, type UsageDockProps } from '../chrome/sidebar/UsageDock';
import { inShell } from '../../lib/shell';
import { RotateAgentButton } from '../chrome/rail/RotateAgentButton';
import { ChatPrsButton } from '../../routes/prs/chat/ChatPrsButton';
import { ChatPrDepsContext } from '../../routes/prs/chat/pr-deps-context';

export type ChatHeaderAgent = ChatAgentHeader & { name: string };

interface ChatHeaderProps {
  session: Session | null;
  messages: Message[];
  isEmpty: boolean;
  isMobile: boolean;
  contextTokens: number;
  contextModel?: string | null;
  lastTurn?: TurnStats;
  onNew: () => void;
  fullLoaded: boolean;
  truncated?: boolean;
  onOpenFull?: (id: string) => void;
  onLoadOlder?: (id: string) => void;
  onOpenSummary?: (id: string) => void;
  setFullLoaded: (v: boolean) => void;
  beforeGrow?: () => void;
  onTerminal?: () => void;
  terminalRunning?: boolean;
  terminalOpen?: boolean;
  usage?: UsageDockProps;
  onRename?: (id: string, title: string) => void;
  onDelete?: (id: string) => void;
  selectedModel?: string;
  // An agent's thread: its mascot and name stand in for the editable session title.
  agent?: ChatHeaderAgent;
  // Phone: the single top bar owns the drawer button (☰ · title · one action).
  onMenu?: () => void;
  teamSlot?: ReactNode;
  agentSwitch?: AgentSwitch;
  phoneTeam?: PhoneTeam;
  restoring?: boolean;
}

export function ChatHeader({ session, messages, isEmpty, contextTokens, contextModel = null, lastTurn, onNew, fullLoaded, truncated, onOpenFull, onLoadOlder, onOpenSummary, setFullLoaded, beforeGrow, onTerminal, terminalRunning, terminalOpen = false, usage, onRename, onDelete, selectedModel, agent, onMenu, teamSlot, agentSwitch, phoneTeam, restoring = false }: ChatHeaderProps) {
  const menu = useHeaderMenu();
  const [renameSignal, setRenameSignal] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [kanbanOpen, setKanbanOpen] = useState(false);
  const [prsSignal, setPrsSignal] = useState(0);
  const [prCount, setPrCount] = useState(0);
  const prDeps = useContext(ChatPrDepsContext);
  const title = agent?.name ?? (session ? session.title : restoring ? '' : 'Nova conversa');

  const saved = !!session && !session.id.startsWith('new-');
  const ranOn = selectedModel ? ranOnOtherModel(selectedModel, messages) : null;
  const history = !isEmpty && saved && onOpenFull
    ? { sessionId: session.id, fullLoaded, truncated, onOpenFull, onLoadOlder, onOpenSummary, setFullLoaded, beforeGrow }
    : null;
  const canExport = !isEmpty;
  const profile = agent?.onProfile ? { open: !!agent.profileOpen, toggle: agent.onProfile } : null;
  const canRename = saved && !agent && !!onRename;
  const canDelete = saved && !agent && !!onDelete;
  const prMarkers = messages.reduce((n, m) => n + (m.role === 'compact' && m.kind === 'pr' ? 1 : 0), 0);
  const prs = (compact: boolean) => saved && <ChatPrsButton sessionId={session.id} markers={prMarkers} compact={compact} />;
  const ctx = contextMeter(contextTokens, contextModel);
  const phoneMenu = !!onMenu;
  const reading = phoneMenu && usage && !inShell() ? readUsage(usage) : null;
  const sheetUsage = !!reading;
  useEffect(() => (sheetUsage ? onUsageRequest(() => setUsageOpen(true)) : undefined), [sheetUsage]);
  const usageHot = !!reading && (reading.paused || reading.warn || (reading.s.pct ?? 0) >= 85);
  const ctxHot = (ctx?.pct ?? 0) >= 85;
  const kanbanPending = phoneTeam?.kanban ? todayPendingCount(phoneTeam.kanban.planner.tasks) : 0;
  const phoneItems = [
    !agent && { icon: 'squarePen', label: 'Nova conversa', onClick: onNew },
    phoneTeam?.kanban && { icon: 'layers', label: 'Kanban', onClick: () => setKanbanOpen(true), count: kanbanPending },
    saved && prDeps && { icon: 'gitPullRequest', label: 'Pull requests', onClick: () => setPrsSignal((n) => n + 1), count: prCount },
  ].filter((i): i is PhoneItem => !!i);
  const phone = phoneMenu
    ? {
        items: phoneItems,
        usage: reading ? { text: reading.s.tip, hot: usageHot, onOpen: () => setUsageOpen(true) } : undefined,
        onTerminal, terminalOpen,
      }
    : undefined;
  // An agent owns one bound thread (BotThread stubs onNew), so a restart control would be dead.
  const onRestart = ctx && ctx.pct >= 70 && !agent ? onNew : undefined;
  const running = usage?.capacity ? `${usage.capacity.live} de ${usage.capacity.cap}` : undefined;
  const hasMenu = phoneMenu || !!ctx || !!turnStatParts(lastTurn) || !!ranOn || !!history || canExport || !!profile || !!agent?.pause || canRename || canDelete;

  const moreMenu = hasMenu && (
    <Popover
      open={menu.open} onClose={menu.close} side="bottom" align="end" label="Mais ações da conversa"
      content={
        <ChatHeaderMenu
          title={session?.title || 'sessao'} messages={messages} lastTurn={lastTurn} ranOn={ranOn}
          selectedModel={selectedModel} history={history} canExport={canExport} profile={profile} pause={agent?.pause} onDone={menu.close} phone={phone}
          contextPct={ctx?.pct ?? null} onRestart={onRestart} running={running} onRename={canRename ? () => setRenameSignal((n) => n + 1) : undefined}
          onDelete={canDelete ? () => setConfirmDelete(true) : undefined}
        />
      }
    >
      <span className="relative inline-flex">
        <IconButton icon="ellipsis" size="xs" label={ctxHot || usageHot ? `Mais ações da conversa, ${[ctxHot && 'contexto cheio', usageHot && 'uso do plano alto'].filter(Boolean).join(' e ')}` : 'Mais ações da conversa'} side="bottom" aria-expanded={menu.open} aria-haspopup="dialog" onClick={menu.toggle} className={phoneMenu ? 'pointer-coarse:h-11 pointer-coarse:w-11' : ''} />
        {(ctxHot || usageHot) && <span aria-hidden className={`pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full ring-2 ring-neutral-950 ${ctxHot ? 'bg-red-400' : 'bg-amber-400'}`} />}
      </span>
    </Popover>
  );
  const terminalButton = onTerminal && (
    <span className="relative inline-flex">
      <IconButton icon="terminal" size="xs" label="Abrir terminais" side="bottom" aria-pressed={terminalOpen} onClick={onTerminal} className={terminalOpen ? 'bg-neutral-800 text-neutral-100' : ''} />
      {terminalRunning && (
        <span className="pointer-events-none absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-neutral-900 bg-green-500" />
      )}
    </span>
  );
  const confirm = confirmDelete && session && onDelete && (
    <ConfirmDelete
      title={session.title || 'esta sessão'}
      onConfirm={() => { onDelete(session.id); setConfirmDelete(false); }}
      onCancel={() => setConfirmDelete(false)}
    />
  );

  if (onMenu) {
    const fresh = !agent && isEmpty;
    return (
      <div className="flex h-[52px] shrink-0 items-center gap-1 px-2">
        <IconButton icon="chevronLeft" label="Conversas" side="bottom" onClick={onMenu} className="pointer-coarse:h-11 pointer-coarse:w-11" />
        <div className="flex min-w-0 flex-1 justify-center">
          <PhoneChatChip
            avatar={agent?.avatar} label={agent ? agent.name : fresh ? 'Deck' : title} sessionId={session?.id}
            renamable={canRename} onRename={onRename} renameSignal={renameSignal}
            onOpen={() => { if (agentSwitch) setSwitchOpen(true); }}
          />
        </div>
        {agent?.actions}
        {agent?.rotate && <RotateAgentButton compact {...agent.rotate} />}
        {moreMenu}
        {saved && prDeps && <ChatPrsButton sessionId={session.id} markers={prMarkers} openSignal={prsSignal} hideTrigger onCount={setPrCount} />}
        {phoneTeam?.kanban && <KanbanModal open={kanbanOpen} onClose={() => setKanbanOpen(false)} planner={phoneTeam.kanban.planner} bots={phoneTeam.kanban.bots} />}
        {switchOpen && agentSwitch && <AgentSwitchSheet {...agentSwitch} onClose={() => setSwitchOpen(false)} />}
        {usage && reading && <UsageSheet {...usage} open={usageOpen} onClose={() => setUsageOpen(false)} />}
        {confirm}
      </div>
    );
  }

  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-(--border) px-4">
      <ChatHeaderIdentity
        agentName={agent?.name} avatar={agent?.avatar} sessionId={session?.id} title={title} editable={saved}
        onRename={onRename} renameSignal={renameSignal} model={selectedModel ?? contextModel ?? undefined}
      />
      <div className="ml-auto flex shrink-0 items-center gap-1 pointer-coarse:gap-3">
        {agent?.actions}
        {teamSlot}
        {prs(false)}
        {terminalButton}
        {usage && !inShell() && <UsageDock {...usage} listenSlash={!sheetUsage} />}
        {moreMenu}
      </div>
      {confirm}
    </div>
  );
}
