import type { ReactNode } from 'react';
import type { DeployWaitView } from './useDeployWaitLine';
import type { UsageDockProps } from '../chrome/sidebar/UsageDock';
import type { ComposerCost } from './send-cost';
import type { Session, Message, ToolTodo } from '../../data/types';
import type { PermMode, Effort, ModelInfo, TurnStats, Caps, SkillMeta, BgAgent, ClaudeLoginView } from '../../../shared/protocol';
import type { Attachment, AttachmentPreview, QueueItem } from '../../useCockpit';
import type { ResumeOfferView } from '../../cockpit/resume-offers';
import type { Phase } from './useChatPanel';
import type { TimedExtra } from './interleave';
import type { AgentsApi } from '../../cockpit/useAgents';
import type { LinkState } from '../bit/turn-bit-state';
import type { CallApi } from './call/useCall';
import type { SessionFilesApi } from './file-panel/useChatFilePanel';
import type { BotView } from '../../routes/equipe/team-view';
import type { PlannerApi } from '../../planner/usePlanner';
import type { TeamBot } from '../../../shared/protocol';

// A Equipe bot's thread: the assistant speaks as the bot, the empty thread has no
// generic suggestions, and delivered team prompts give way to the traffic rows.
export interface ChatBotDecor {
  name: string;
  avatar: ReactNode;
  empty: ReactNode;
  hideMessage: (m: Message) => boolean;
  extras: TimedExtra<ReactNode>[];
  header?: ChatAgentHeader;
}

// What the one-line header shows for an agent's thread instead of the session title.
// Phone header: what the "Trocar agente" sheet lists and does.
export interface AgentSwitch {
  views: BotView[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onFree: () => void;
}

// Phone header: the team shortcuts that live in the "…" menu instead of the bar.
export interface PhoneTeam {
  kanban?: { planner: PlannerApi; bots?: TeamBot[] };
}

export interface ChatAgentHeader {
  avatar: ReactNode;
  actions?: ReactNode;
  onProfile?: () => void;
  profileOpen?: boolean;
  pause?: { paused: boolean; onSet: (paused: boolean) => void };
  rotate?: { busy: boolean; onConfirm: () => void };
}

export interface ChatPanelProps {
  onRotateAgent?: (botId: string) => void;
  // Owned above the panel: the panel remounts when a new chat's key migrates to
  // its real id, right when the reply is due to be spoken.
  call: CallApi;
  // Read-only file panel for paths in the chat; absent = paths stay plain text.
  sessionFiles?: SessionFilesApi;
  // Admin only: what the pending deploy waits on.
  deployWait?: DeployWaitView;
  // Live line under the thread while a turn runs (Equipe's rotating bot status).
  turnStatus?: ReactNode;
  // Header chip for the team (stack + sheet) when the rail does not fit.
  teamSlot?: ReactNode;
  agentSwitch?: AgentSwitch;
  phoneTeam?: PhoneTeam;
  // Slim line under the composer (machine chip, quota reset): lives in the chat column so it
  // tracks the team rail instead of sliding under it.
  footer?: ReactNode;
  // Reload in progress: a session will be restored, so never show the empty new-chat screen.
  restoring?: boolean;
  botDecor?: ChatBotDecor;
  // Link to the agent; a dead one puts the chat's Bit to sleep.
  conn?: LinkState;
  session: Session | null;
  messages: Message[];
  phase: Phase;
  // Final CLI result already seen; hides the working indicators until `done`.
  settled?: boolean;
  // Escrita externa (turno do terminal) na sessão ativa há <5s — acende a
  // estrelinha mesmo sem run do app (paridade com acompanhar pelo terminal).
  terminalBusy?: boolean;
  // Estado corrente da lista de tarefas (arquivo inteiro, via frame history) —
  // fallback do tray quando a janela visível não tem snapshot (pós-compact).
  sessionTodos?: ToolTodo[];
  draft: string;
  setDraft: (v: string) => void;
  onSend: (text: string, modeOverride?: PermMode) => void;
  onPrompt: (text: string) => void;
  onApproveWorkflow?: (text: string) => void;
  onStop: () => void;
  mode: PermMode;
  setMode: (m: PermMode) => void;
  caps: Caps | null;
  claudeReady?: boolean;
  claudeLogin?: ClaudeLoginView;
  agents?: AgentsApi;
  onClaudeLoginStart?: () => void;
  onClaudeLoginCode?: (code: string) => void;
  onClaudeLoginCancel?: () => void;
  bypass: boolean;
  setBypass: (b: boolean) => void;
  model: string;
  setModel: (m: string) => void;
  // Set when the server will use a fixed model anyway (a bot's own model): the
  // picker turns into a read-only label instead of a choice that is ignored.
  modelLocked?: string;
  models: ModelInfo[];
  onRefreshModels: () => void;
  effort: Effort;
  setEffort: (e: Effort) => void;
  skills: SkillMeta[];
  selectedSkills: string[];
  setSelectedSkills: (ids: string[]) => void;
  mcpServers: string[];
  selectedMcps: string[];
  setSelectedMcps: (ids: string[]) => void;
  slashCommands: string[];
  contextTokens: number;
  // Modelo PEDIDO da sessão: decide se o medidor mede sobre 200k ou sobre 1M.
  contextModel?: string | null;
  sendCost?: ComposerCost | null;
  liveTurnTokens?: number;
  turnStartedAt?: number;
  bgAgents?: BgAgent[];
  lastTurn?: TurnStats;
  onNew: () => void;
  onHandoff?: (sessionId: string) => void;
  handoffBusy?: boolean;
  attachments: Attachment[];
  onUpload: (file: File) => void;
  onRemoveAttachment: (path: string) => void;
  attPreview?: AttachmentPreview | null;
  onAttOpen?: (path: string, name: string) => void;
  onAttClose?: () => void;
  attThumbs?: Record<string, string>;
  onAttThumb?: (path: string) => void;
  onEditUser?: (id: string, text: string) => void;
  onQuote?: (text: string) => void;
  onMemorize?: (text: string) => void;
  onRename?: (id: string, title: string) => void;
  onDelete?: (id: string) => void;
  onOpenFull?: (id: string) => void;
  onLoadOlder?: (id: string) => void;
  onOpenSummary?: (id: string) => void;
  truncated?: boolean;
  onShowHelp?: () => void;
  lastEnd?: string;
  focusSignal?: number;
  onTerminal?: () => void;
  terminalRunning?: boolean;
  terminalOpen?: boolean;
  usage?: UsageDockProps;
  isMobile?: boolean;
  onMenu?: () => void;
  // Teclado virtual aberto no celular: o chat enxuga tudo que não é mensagem
  // (só sobram ~150px de thread num viewport de 420).
  keyboardOpen?: boolean;
  quotaPaused?: boolean;
  capacityFull?: boolean;
  quotaResetsAt?: number | null;
  queue: QueueItem[];
  queueAdd: (text: string) => void;
  queueRetarget?: (sessionKey: string, model: string) => void;
  queueRemove: (sessionKey: string, id: string) => void;
  queueEdit: (sessionKey: string, id: string, text: string) => void;
  queueMove: (sessionKey: string, id: string, dir: -1 | 1) => void;
  queueClear: (sessionKey: string) => void;
  queuePaused: boolean;
  queueReleaseAt?: number;
  queueSetPaused: (v: boolean) => void;
  queueRetry: (sessionKey: string, id: string) => void;
  queueRunBg: (sessionKey: string, id: string, model?: string) => void;
  queueRunNow: (sessionKey: string, id: string) => void;
  queueForce: (sessionKey: string) => void;
  resumeOffer?: ResumeOfferView | null;
  resumeRun?: (sessionKey: string) => void;
}
