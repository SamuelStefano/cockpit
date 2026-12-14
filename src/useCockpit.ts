import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { markAgentRestarting } from './app/restartNotice';
import type { Session, Message, Block, ToolTodo } from './data/types';
import type { ClientMsg, ServerMsg, SysStats, CapacityInfo, PermMode, Effort, ModelInfo, TurnStats, Caps, PlanUsage, ParkedView, BgAgent, ClaudeLoginView, ClaudeAccount } from '../shared/protocol';
import { loadPref, savePref, setPref, usePrefListener } from './lib/persist';
import { MODE_KEY, MODEL_KEY, EFFORT_KEY } from './lib/account-prefs';
import { persistableModelOverrides } from './cockpit/model-overrides';
import { SUPABASE_ENABLED, supabase } from './lib/supabase';
import { SealedSocket } from './cockpit/sealed-socket';
import { boxHealthStore } from './cockpit/box-health-store';
import { boxStore, rosterMsg } from './cockpit/boxes-store';
import { onAuthClose, tokenUnchangedAndLive, RELAY_AUTH_RETRY_MS, shouldRefreshSession, dialOnTokenChange } from './cockpit/ws-auth';
import { TOKEN_EXPIRED_CLOSE, TOKEN_EXPIRED_EVENT } from './lib/auth-events';
import { useClientVisibility } from './cockpit/useClientVisibility';
import { loadSeen, saveSeen } from './cockpit/box-unread';
import { requestNotifyPermission, notifyTurnDone, notifyTurnError } from './lib/notify';
import { claimGameOnce, recordGameEvent } from './game/game-bus';
import { toolGameEvent } from './game/real-events';
import { wsBase, withBox, wsUrlWithToken, newId, metaToSession, mergeServerSessions, adoptClaimedRow, dedupById, mergeSeen, isCronPing } from './cockpit/session';
import { setTtsSender, handleTtsMsg } from './cockpit/tts-bus';
import { computeStalled, computeUpdated } from './cockpit/signals';
import { upsertTool, appendDelta, appendThinking } from './cockpit/blocks';
import { selectEvictions, pruneRefs } from './cockpit/evict';
import { resolveKey, moveKey } from './cockpit/migrate';
import { addOffer, clearOffer, type ResumeOffers, type ResumeOfferView } from './cockpit/resume-offers';
import { mergeHistory, prependHistory } from './cockpit/history';
import { liveTokens } from './cockpit/live-tokens';
import { persistableDrafts, DRAFTS_SAVE_MS } from './cockpit/drafts';
import type { UnsentWork } from './app/auto-reload';
import { insertCompact } from './cockpit/insert-compact';
import { seedRunStart } from './cockpit/run-start';
import { useTerminals, type TermApi } from './cockpit/useTerminals';
import { useDrops, type Drops } from './cockpit/useDrops';
import { useVault, type Vault } from './cockpit/useVault';
import { useCrons, type Crons } from './cockpit/useCrons';
import { useTeam, type Team } from './cockpit/useTeam';
import { useAgentHistory, type AgentHistoryApi } from './cockpit/useAgentHistory';
import { useBotFiles, type BotFiles } from './cockpit/useBotFiles';
import { useDeliverables } from './cockpit/useDeliverables';
import { useDeployWait } from './cockpit/useDeployWait';
import type { BotFilesApi } from './routes/equipe/equipe-props';
import { useSessionFiles, type SessionFiles } from './cockpit/useSessionFiles';
import { useBotComputer, type BotComputers } from './cockpit/useBotComputer';
import { useTeamWall, type TeamWallApi } from './cockpit/useTeamWall';
import { useVillagePanel, type VillagePanelApi } from './cockpit/useVillagePanel';
import { useVillageRound, type VillageRoundApi } from './cockpit/useVillageRound';
import { useBlockers, type BlockersApi } from './cockpit/useBlockers';
import { useHeldMessages, type HeldApi } from './cockpit/useHeldMessages';
import { useGrokUsage, type GrokUsage } from './cockpit/useGrokUsage';
import { botDraftKey } from '../shared/team';
import { botAliases } from './cockpit/bot-alias';
import { usePoints, type Points } from './cockpit/usePoints';
import { useContexts, type Contexts } from './cockpit/useContexts';
import { useSkills, type Skills } from './cockpit/useSkills';
import { useMemories, type Memories } from './cockpit/useMemories';
import { useGraphs, type Graphs } from './cockpit/useGraphs';
import { usePlanner, type PlannerApi } from './planner/usePlanner';
import { useCanvas, type CanvasApi } from './cockpit/useCanvas';
import { buildForkWire, buildSendWire as buildSendWirePure } from './cockpit/send-wire';
import { MAX_PROMPT_BYTES, MAX_UPLOAD_BYTES, uploadWatchdogMs } from '../shared/limits';
import { aliasRoutedKey, type PendingCanvasSend } from './cockpit/canvas-send-tracker';
import { useIncidents } from './cockpit/useIncidents';
import { useAdmin, type Admin } from './cockpit/useAdmin';
import { useMcps, type Mcps } from './cockpit/useMcps';
import { useClaudeImport, type ClaudeImportApi } from './cockpit/useClaudeImport';
import { useAgents, type AgentsApi } from './cockpit/useAgents';
import type { Connection } from '../shared/connections';
import type { ProbeResult } from '../shared/provider-probe';
import { useConnections } from './cockpit/useConnections';
import { useProviderProbe } from './cockpit/useProviderProbe';
import { promoteModel } from './cockpit/promote-model';
import { resolveSessionModel } from './cockpit/session-model';
import { createReopenThrottle } from './cockpit/reopen-throttle';
import { stripLongContext } from '../shared/long-context';
import { composerCost, type ComposerCost } from './components/chat/send-cost';
import { addThumb, shouldRequestThumb } from './lib/att-thumb-cache';
import { fileSig, isFreshUpload } from './components/chat/dedupe-uploads';
import { encodeAttachments, parseAttachments } from '../shared/parse-attachments';
import { loadPendingAtts, savePendingAtts, addPendingAtt, movePendingAtts, clearPendingAtts, restoreAttachments } from './lib/pending-atts';
import { digestFile, rememberSent, forgetSent, markDuplicates, SENT_HASHES_KEY, type SentHashes, type DupKind } from './lib/sent-attachments';

// Reexport: os domínios-folha migraram pra hooks próprios em ./cockpit, e os
// consumidores importam estes tipos daqui há tempo.
export type { ContextDoc } from './cockpit/useContexts';
export type { SkillDoc } from './cockpit/useSkills';
export type { GraphQueryState, GraphNodeOp } from './cockpit/useGraphs';
export interface Attachment { name: string; path: string; text?: string; s3url?: string; uploading?: boolean; clientId?: string; hash?: string; dup?: DupKind }
export interface AttachmentPreview { path: string; name: string; dataB64?: string; error?: string }
// O servidor guarda o item da fila sob a chave com que a sessão NASCEU (`new-xxx`
// enquanto ela ainda não tem id real) e nunca re-keyea. O display migra pro
// sessionId no primeiro `done`, então filtrar a fila por `sessionKey` cru fazia a
// fila inteira sumir da tela — inclusive depois de furar a fila, que fecha um turno
// e dispara a migração. `key` é a chave de DISPLAY; `sessionKey` segue sendo a do fio.
export type QueueItem = ParkedView & { key: string };
export type { TermApi };
import type { ConnState } from './components/primitives';
import { recordClose, recordConnEvent } from './app/connectionTelemetry';
import { toast } from './components/primitives/toast-bus';
import { benchDispatch, failAllBenchPending, setBenchSender } from './components/primitives/livepreview/bench-bus';
import { failAllPrsPending, notePrsRefusal, prsDispatch, setPrsSender } from './routes/prs/prs-bus';
import type { Phase } from './components/Chat';

// Heartbeat app-level (watchdog de socket meio-aberto). Manda um ping a cada
// HEARTBEAT_MS e força reconexão se ficar HEARTBEAT_STALE_MS sem NENHUM frame — um
// socket vivo com browser aberto recebe stats a cada 2s, então o silêncio longo só
// acontece num link morto (relay/NAT dropou sem FIN). STALE bem acima da cadência
// de stats pra não reconectar à toa.
const HEARTBEAT_MS = 15_000;
const HEARTBEAT_STALE_MS = 40_000;
// Canvas prompt bar: window to correlate a late server-side send rejection
// (prompt too large, queue cheia) back to the text that caused it.
const CANVAS_SEND_PENDING_MS = 20_000;

// A superfície pública dos domínios-folha é a dos próprios hooks, menos os canais
// internos: `onMsg` (dispatch), `onGraphReconnect`
// (gancho do socket).
type LeafApis = Omit<Drops & Vault & Crons & Team & BotFiles & AgentHistoryApi & Pick<SessionFiles, 'sessionFileData' | 'onSessionFileGet'> & BotComputers & TeamWallApi & VillagePanelApi & { villageRound: VillageRoundApi } & { deliverables: BotFilesApi } & ReturnType<typeof useDeployWait> & GrokUsage & Points & Contexts & Memories & Skills & Graphs & CanvasApi & Admin, 'onMsg' | 'onGraphReconnect' | 'onCanvasReconnect'>;

export interface Cockpit extends LeafApis {
  incidents: ReturnType<typeof useIncidents>['incidents'];
  onIncidentsGet: () => void;
  blockers: BlockersApi;
  held: HeldApi;
  planner: PlannerApi;
  agents: AgentsApi;
  claudeImport: ClaudeImportApi;
  mcps: Mcps['mcps'];
  mcpsBusy: boolean;
  onMcpsGet: () => void;
  connections: Connection[];
  connectionsLoaded: boolean;
  onConnectionsGet: () => void;
  probeResult: ProbeResult | null;
  probeBusy: boolean;
  onProviderProbe: (endpoint: string, key?: string) => boolean;
  onProviderProbeReset: () => void;
  onLaunchAgent: (prompt: string, title: string) => string | null;
  onSendTo: (sessionId: string, text: string) => boolean;
  onOpenBot: (botId: string, sessionId: string | undefined, title: string) => void;
  // `at`: when the server actually rejected — lets a stale, never-dismissed
  // error (no open terminal ever consumed it) be told apart from the send it
  // ACTUALLY belongs to, by any caller correlating against a later event
  // (useCanvasRoute.ts's stuck-continue-card effect, review #597 follow-up).
  canvasSendError: { sessionId: string; text: string; message: string; at: number } | null;
  dismissCanvasSendError: () => void;
  onLaunchFork: (parentSessionId: string, cardId: string, text: string) => boolean;
  canvasForkRuns: Record<string, { key: string; at: number }>;
  // A local run key (`new-<uuid>`, or a fork id) -> the real session id, known
  // as EARLY as the first server frame that carries it (the 'system'/'replay'
  // frame with sessionId — well before migrateKey's own 'done'-time migration,
  // which is deliberately delayed for internal bookkeeping; see migratedTo).
  // Read by useCanvasRoute.ts's extraBoundIds so a card's session stops
  // doubling as its own standalone kanban item as soon as the id is known,
  // not only once the turn closes.
  pendingSessionIds: Record<string, string>;
  sessions: Session[];
  loading: boolean;
  activeId: string;
  setActiveId: (id: string) => void;
  messages: Message[];
  threads: Record<string, Message[]>;
  onLoadThread: (id: string) => void;
  terminalBusy: boolean;
  sessionTodos?: ToolTodo[];
  allSessionTodos: Record<string, ToolTodo[]>; // every session, for the Base screen
  phase: Phase;
  settled: boolean;
  running: Set<string>;
  runningAnywhere: Set<string>; // running ∪ live in the other backend process (display only)
  stalled: Set<string>;
  updated: Set<string>;
  seen: Record<string, number>;
  runStart: Record<string, number>;
  draft: string;
  setDraft: (v: string) => void;
  unsent: UnsentWork;
  conn: { ws: ConnState; sse: ConnState };
  reconnectNow: (opts?: { force?: boolean }) => void;
  authRequired: boolean;
  agentOnline: boolean;
  submitToken: (token: string) => void;
  rate: { resetsAt: number; status: string } | null;
  planUsage: PlanUsage | null;
  // Até quando a conta recusa a leitura do uso (429); null = sem bloqueio.
  planBlockedUntil: number | null;
  planReadAt: number | null;
  stats: SysStats | null;
  capacity: CapacityInfo | null;
  mode: PermMode;
  setMode: (m: PermMode) => void;
  caps: Caps | null;
  claudeReady: boolean;
  claudeLogin: ClaudeLoginView;
  onClaudeLoginStart: () => void;
  onClaudeLoginCode: (code: string) => void;
  onClaudeLoginCancel: () => void;
  claudeAccount: ClaudeAccount | null;
  onClaudeAccountGet: () => void;
  onClaudeLogout: () => void;
  bypass: boolean;
  setBypass: (b: boolean) => void;
  model: string;
  setModel: (m: string) => void;
  models: ModelInfo[];
  onRefreshModels: () => void;
  onRefreshPlanUsage: (force?: boolean) => void;
  // Quando o servidor volta a poder ler o uso (429 ou orçamento da hora esgotado).
  planNextReadAt: number | null;
  effort: Effort;
  setEffort: (e: Effort) => void;
  selectedSkills: string[];
  setSelectedSkills: (ids: string[]) => void;
  mcpServers: string[];
  selectedMcps: string[];
  setSelectedMcps: (ids: string[]) => void;
  slashCommands: string[];
  term: TermApi;
  discoveredTerms: string[];
  listTerms: () => void;
  archived: Session[];
  contextTokens: number;
  contextModel: string | null;
  usageModel: Record<string, string>;
  sendCost: ComposerCost | null;
  liveTurnTokens: number;
  turnStartedAt?: number;
  bgAgents: BgAgent[];
  allBgAgents: Record<string, BgAgent[]>; // every session, for the Base screen
  usage: Record<string, number>;
  truncated: boolean;
  lastTurn?: TurnStats;
  lastEnd?: string;
  // sessionKey -> endReason (budget/max_turns), the FULL map (not just the
  // active session's own lastEnd) — the canvas needs it for every session's
  // kanban item, not just whichever chat is currently open.
  interrupted: Record<string, string>;
  searchResults: Session[];
  onSearch: (q: string) => void;
  marathon: Set<string>;
  onToggleMarathon: (id: string, on: boolean) => void;
  attachments: Attachment[];
  onUpload: (file: File) => void;
  onRemoveAttachment: (path: string) => void;
  attPreview: AttachmentPreview | null;
  onAttOpen: (path: string, name: string) => void;
  onAttClose: () => void;
  attThumbs: Record<string, string>;
  onAttThumb: (path: string) => void;
  onSend: (text: string, modeOverride?: PermMode) => void;
  onApproveWorkflow: (text: string) => void;
  onEditUser: (msgId: string, text: string) => void;
  onStop: (sessionKey?: string) => void;
  onNew: () => void;
  onNewWithDraft: (text: string) => string;
  onHandoff: (sessionId: string) => void;
  handoffBusy: boolean;
  onFunnel: (sessionIds: string[]) => void;
  funnelBusy: boolean;
  onRename: (id: string, title: string) => void;
  onDescribe: (id: string, summary: string) => void;
  onClose: (id: string) => void;
  onDelete: (id: string) => void;
  onUnhide: (id: string) => void;
  onOpenFull: (id: string) => void;
  onLoadOlder: (id: string) => void;
  onOpenSummary: (id: string) => void;
  queue: QueueItem[];
  queueAdd: (text: string) => void;
  queueRemove: (sessionKey: string, id: string) => void;
  queueEdit: (sessionKey: string, id: string, text: string) => void;
  queueMove: (sessionKey: string, id: string, dir: -1 | 1) => void;
  queueClear: (sessionKey: string) => void;
  queuePaused: boolean;
  queueReleaseAt: number;
  queueSetPaused: (v: boolean) => void;
  queueRetarget: (sessionKey: string, model: string) => void;
  queueRetry: (sessionKey: string, id: string) => void;
  queueRunBg: (sessionKey: string, id: string, model?: string) => void;
  queueRunNow: (sessionKey: string, id: string) => void;
  queueForce: (sessionKey: string) => void;
  resumeOffer: ResumeOfferView | null;
  resumeRun: (sessionKey: string) => void;
}

// Referência estável p/ sessão sem agentes de fundo — evita novo array a cada
// render (que re-dispararia efeitos/memos do consumidor sem mudança real).
const EMPTY_AGENTS: BgAgent[] = [];

export function useCockpit(): Cockpit {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveIdState] = useState<string>('');
  const [threads, setThreads] = useState<Record<string, Message[]>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>(() => loadPref('drafts', {} as Record<string, string>));
  const [phases, setPhases] = useState<Record<string, Phase>>({});
  // Keys whose CLI already emitted the final result; display-only, cleared on any new activity and on `done`.
  const [settledKeys, setSettledKeys] = useState<Record<string, boolean>>({});
  const markSettled = useCallback((key: string, on: boolean) => {
    setSettledKeys((s) => (!!s[key] === on ? s : { ...s, [key]: on }));
  }, []);
  const [lastUsageAt, setLastUsageAt] = useState<Record<string, number>>({});
  // Espelho síncrono pro handler do WS (closure estável não enxerga o state).
  const phasesRef = useRef<Record<string, Phase>>({});
  useEffect(() => { phasesRef.current = phases; }, [phases]);
  const lastActivity = useRef<Record<string, number>>({}); // sessionKey -> ts do último frame; alimenta o watchdog de "sessão quieta"
  const runStartRef = useRef<Record<string, number>>({}); // sessionKey -> ts em que o turno começou; alimenta o cronômetro do card
  const [runStart, setRunStart] = useState<Record<string, number>>({});
  const [clockTick, setClockTick] = useState(0); // re-render periódico p/ recomputar quietas sem novo evento
  const [conn, setConn] = useState<{ ws: ConnState; sse: ConnState }>({ ws: 'reconnecting', sse: 'reconnecting' });
  const [rate, setRate] = useState<{ resetsAt: number; status: string } | null>(null);
  const [planUsage, setPlanUsage] = useState<PlanUsage | null>(null);
  // Instante até quando a conta recusa a leitura do uso (429) — ver [[UsagePanel]].
  const [planBlockedUntil, setPlanBlockedUntil] = useState<number | null>(null);
  const [planReadAt, setPlanReadAt] = useState<number | null>(null);
  const [planNextReadAt, setPlanNextReadAt] = useState<number | null>(null);
  const [marathon, setMarathon] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState<SysStats | null>(null);
  const [capacity, setCapacity] = useState<CapacityInfo | null>(null);
  const [bgAgents, setBgAgents] = useState<Record<string, BgAgent[]>>({}); // sessionKey -> agentes de fundo ativos
  const [archived, setArchived] = useState<Session[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({}); // sessionKey -> tokens de contexto
  // sessionKey -> modelo PEDIDO no último turno. É o único lugar onde a marca
  // `[1m]` sobrevive (o id efetivo da API não a carrega), e é o que decide se o
  // medidor daquela sessão vale sobre 200k ou sobre 1M.
  const [usageModel, setUsageModel] = useState<Record<string, string>>({});
  const usageRef = useRef<Record<string, number>>({}); // espelho de `usage` p/ ler o contexto no início do turno sem depender do closure stale
  const turnBaseRef = useRef<Record<string, number>>({}); // sessionKey -> contexto no início do turno; o gasto AO VIVO do turno = contexto atual - base
  const [liveTurn, setLiveTurn] = useState<Record<string, number>>({}); // sessionKey -> tokens gastos NESTE turno (ao vivo), pro indicador estilo terminal
  const liveCharsRef = useRef<Record<string, number>>({}); // sessionKey -> chars de saída (texto+thinking) que já fizeram streaming neste turno; o CLI só reporta usage no fim, então estimamos os tokens AO VIVO daqui (~4 chars/token)
  const liveRealRef = useRef<Record<string, number>>({}); // sessionKey -> turnTokens REAL (incl. cache) reportado pelo server a cada chamada API; piso do ticker pra ele bater com o terminal (a estimativa por chars seria só centenas)
  const [truncated, setTruncated] = useState<Record<string, boolean>>({}); // sessionKey -> open dropou histórico antigo
  const [turnStats, setTurnStats] = useState<Record<string, TurnStats>>({}); // sessionKey -> custo/duração reais do último turno
  const [interrupted, setInterrupted] = useState<Record<string, string>>({}); // sessionKey -> endReason (budget/max_turns) p/ oferecer "continuar"
  // Sessions with a turn live in the OTHER Deck backend process ('live-elsewhere').
  const [liveElsewhere, setLiveElsewhere] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<Session[]>([]);
  const searchQ = useRef('');
  const [queue, setQueue] = useState<QueueItem[]>([]); // fila estacionada (servidor), broadcast dos queue-*
  const [queueReleaseAt, setQueueReleaseAt] = useState(0);
  const [queuePaused, setQueuePausedState] = useState(false); // pausa manual da fila (servidor)
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const attachmentsRef = useRef<Attachment[]>([]);
  // Sessão de ORIGEM de cada upload em voo (clientId → sessionKey). O ack 'uploaded'
  // pode chegar depois de trocar de sessão; sem isto o anexo caía na sessão ativa
  // no momento (a imagem "vazava" pro chat aberto). Casa o ack de volta na origem.
  const uploadOrigin = useRef<Map<string, string>>(new Map());
  // Assinaturas recém-enviadas: chokepoint único de dedup (todos os caminhos de
  // anexo passam por onUpload). Mata o print/foto que chega repetido virando 4 chips.
  const recentUploadSigs = useRef<Map<string, number>>(new Map());
  // Hash de conteúdo por upload em voo (clientId → hash): o ack 'uploaded' troca o
  // chip otimista pelo real e sem isto o hash se perdia na troca.
  const uploadHashes = useRef<Map<string, string>>(new Map());
  // clientIds cujo chip o usuário removeu ANTES do ack chegar: o ack não pode
  // reinserir o anexo que ele acabou de cancelar.
  const removedUploads = useRef<Set<string>>(new Set());
  const [sentHashes, setSentHashes] = useState<SentHashes>(() => loadPref<SentHashes>(SENT_HASHES_KEY, {}));
  const noteSent = useCallback((key: string, atts: Attachment[]) => {
    setSentHashes((prev) => {
      const next = rememberSent(prev, key, atts.map((a) => a.hash ?? ''));
      if (next !== prev) savePref(SENT_HASHES_KEY, next);
      return next;
    });
  }, []);
  // Anexos de um envio que o servidor ainda não aceitou. Os chips são limpos no
  // envio (senão a imagem vazaria pro próximo prompt), então sem este registro uma
  // recusa devolvia só o texto e os anexos se perdiam.
  const pendingAtts = useRef<Map<string, Attachment[]>>(new Map());
  // Helper: aplica uma mudança no array de anexos (estado + ref + persiste por sessão).
  const setAtts = useCallback((next: Attachment[]) => {
    attachmentsRef.current = next;
    setAttachments(next);
    savePendingAtts(activeRef.current, next);
  }, []);
  // Envio recusado: os anexos voltam pro composer junto do texto e as assinaturas
  // deixam de contar como enviadas (nada chegou ao agente).
  const restorePendingAtts = useCallback((key: string) => {
    const atts = pendingAtts.current.get(key);
    if (!atts?.length) return;
    pendingAtts.current.delete(key);
    if (key === activeRef.current) setAtts(restoreAttachments(attachmentsRef.current, atts));
    else savePendingAtts(key, restoreAttachments(loadPendingAtts(key), atts));
    setSentHashes((prev) => {
      const next = forgetSent(prev, key, atts.map((a) => a.hash ?? ''));
      if (next !== prev) savePref(SENT_HASHES_KEY, next);
      return next;
    });
  }, [setAtts]);
  const [attPreview, setAttPreview] = useState<AttachmentPreview | null>(null);
  const [attThumbs, setAttThumbs] = useState<Record<string, string>>({});
  const attThumbsRef = useRef<Record<string, string>>({});
  const thumbPending = useRef<Set<string>>(new Set());
  // Paths já pedidos NÃO re-pedem mesmo se expulsos do cache — evita livelock
  // de eviction quando as imagens montadas somam mais que o teto do cache.
  const thumbRequested = useRef<Set<string>>(new Set());
  const [mode, setMode] = useState<PermMode>(() => loadPref<PermMode>(MODE_KEY, 'auto'));
  const modeRef = useRef<PermMode>(mode);
  const [caps, setCaps] = useState<Caps | null>(null);
  const capsRef = useRef<Caps | null>(null);
  // Default true: só mostramos o aviso quando o backend confirma ready:false, pra
  // não piscar um alerta assustador antes da 1ª mensagem (ou com backend antigo).
  const [claudeReady, setClaudeReady] = useState<boolean>(true);
  const [claudeAccount, setClaudeAccount] = useState<ClaudeAccount | null>(null);
  const [claudeLogin, setClaudeLogin] = useState<ClaudeLoginView>({ state: 'idle' });
  const [bypass, setBypass] = useState<boolean>(false); // nunca persistido: opt-in por sessão, default off
  const bypassRef = useRef<boolean>(false);
  // Modelo por SESSÃO — nunca global: trocar a versão numa conversa não pode
  // vazar pra as outras. defaultModel é só a semente (última escolhida) pra
  // sessões NOVAS; modelBySession guarda o override real de cada conversa.
  const [defaultModel, setDefaultModel] = useState<string>(() => loadPref<string>(MODEL_KEY, 'sonnet'));
  const defaultModelRef = useRef<string>(defaultModel);
  const [modelBySession, setModelBySession] = useState<Record<string, string>>(() => loadPref<Record<string, string>>('modelBySession', {}));
  const modelBySessionRef = useRef<Record<string, string>>(modelBySession);
  const [models, setModels] = useState<ModelInfo[]>([]);
  // Nível de pensamento (--effort). Default 'low': sem isto o CLI usa o default da
  // conta (alto) e queima thinking tokens até em pedido simples — maior driver de gasto.
  const [effort, setEffort] = useState<Effort>(() => loadPref<Effort>(EFFORT_KEY, 'low'));
  const effortRef = useRef<Effort>(effort);
  // Modo/modelo/esforço agora seguem a CONTA ([[account-prefs.ts]]): a hidratação
  // escreve a pref de fora do React, e sem escutar o estado daqui continuaria no
  // valor deste aparelho (o celular abriria em 'auto' depois de eu trocar no PC).
  usePrefListener<PermMode>(MODE_KEY, (m) => { modeRef.current = m; setMode(m); });
  usePrefListener<string>(MODEL_KEY, (m) => { defaultModelRef.current = m; setDefaultModel(m); });
  usePrefListener<Effort>(EFFORT_KEY, (e) => { effortRef.current = e; setEffort(e); });
  const [slashCommands, setSlashCommands] = useState<string[]>(() => loadPref<string[]>('slashCommands', []));
  // Skills selecionadas p/ os próximos prompts (ids). Vazio = todas ativas (default).
  // Persiste como pref global, igual modelo/teto; o ref deixa o onSend ler o atual.
  const [selectedSkills, setSelectedSkills] = useState<string[]>(() => loadPref<string[]>('selectedSkills', []));
  const selectedSkillsRef = useRef<string[]>(selectedSkills);
  // MCP por sessão: default VAZIO = nenhum MCP (--strict-mcp-config no backend).
  // Cada server custa ~5-20k tokens/chamada; ligar só o necessário corta o gasto.
  const [selectedMcps, setSelectedMcps] = useState<string[]>(() => loadPref<string[]>('selectedMcps', []));
  const selectedMcpsRef = useRef<string[]>(selectedMcps);
  const [mcpServers, setMcpServers] = useState<string[]>([]); // nomes disponíveis (mensagem mcp-servers no connect)
  // sessionId -> mtime já visto. Sessão cujo mtime no servidor avançou além do
  // visto = "atualizada" (produziu output enquanto você não olhava — run noturno).
  // The app remounts on a box switch, so this is fixed for the life of the hook.
  const seenBox = useRef(boxStore.get().pref).current;
  const [seen, setSeen] = useState<Record<string, number>>(() => loadSeen(seenBox));
  // Sessão ativa com escrita vinda de FORA do app (claude no terminal) há <5s.
  const [terminalBusyId, setTerminalBusyId] = useState<string | null>(null);
  // Snapshot corrente da lista de tarefas por sessão (vem no frame history).
  const [sessionTodos, setSessionTodos] = useState<Record<string, ToolTodo[]>>({});
  // Tópicos de continuação sugeridos pós-turno (chips estilo ChatGPT), por sessão.
  // Efêmeros: somem ao enviar a próxima mensagem (novo turno gera novos).
  // Turno que morreu e o servidor decidiu NÃO retomar sozinho: o motivo fica na
  // tela com um botão de retomada até o próximo turno da sessão.
  const [resumeOffers, setResumeOffers] = useState<ResumeOffers>({});
  // A canvas prompt-bar send the server later rejects (prompt too large, fila
  // cheia): correlated back via pendingCanvasSend so the exact window can
  // restore the text and toast, instead of it just vanishing.
  const [canvasSendError, setCanvasSendError] = useState<{ sessionId: string; text: string; message: string; at: number } | null>(null);
  // cardId -> the real forkId a 'canvas-card-fork-ok' just handed back, so
  // useCanvasRoute can bind it into pendingLaunch (the same "rodando" overlay
  // a client-launched runCard or a server-side flow run already gets) without
  // waiting for the next graph rebuild to discover the marker-bound edge.
  const [canvasForkRuns, setCanvasForkRuns] = useState<Record<string, { key: string; at: number }>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const runMsg = useRef<Record<string, string>>({});      // sessionKey -> assistant msgId em voo
  const inFlight = useRef<Set<string>>(new Set());        // sessionKeys com turno em voo — guarda síncrona contra envio duplo (runMsg só é setado no `started`)
  const stopping = useRef<Set<string>>(new Set());        // sessionKeys parados pelo usuário: o kill leva até 5s (SIGTERM→SIGKILL) e frames tardios re-acenderiam o phase. Limpo no `done`/`error`.
  const resumeId = useRef<Record<string, string>>({});    // sessionKey -> claude sessionId p/ --resume
  const opened = useRef<Set<string>>(new Set());          // sessionKeys cujo histórico já foi pedido
  // Visão escolhida por sessão. 'full' = "ver tudo"/paginou pra trás: as reaberturas
  // automáticas (touch/reconnect) têm que re-pedir open-full, não open. 'chain' = o
  // usuário voltou ao resumido de propósito, e o servidor não deve sobrepor.
  const viewMode = useRef<Record<string, 'chain' | 'full'>>({});
  const extBusyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Re-checked when the (possibly trailing) reopen fires: the session may have
  // been left, or a run of this app may have started, in the meantime.
  const touchReopen = useRef<ReturnType<typeof createReopenThrottle> | null>(null);
  const touchReopenFire = useRef<(id: string) => void>(() => {});
  const migratedTo = useRef<Record<string, string>>({});  // new-xxx -> claude sessionId já migrado (idempotência: 2º `done` não re-migra nem zera o thread)
  // State, só p/ consumidores de fora (useCanvasRoute extraBoundIds) que
  // precisam de algo que dispare re-render — o resto deste hook lê
  // migratedTo.current/resumeId.current direto, síncrono, sem esperar. NÃO é
  // um espelho do migratedTo ref: aquele só ganha a entrada em migrateKey, no
  // 'done' do turno (de propósito — ver o comentário de migrateKey sobre por
  // que a migração INTERNA espera o turno fechar). Este state, ao contrário,
  // é alimentado assim que o PRIMEIRO frame do servidor carrega o sessionId
  // real ('system'/'replay', bem antes do 'done') — o card review #600 achou
  // que sem isso a janela entre o card mostrar duas vezes (card + item solto
  // do kanban) e o grafo pegar a aresta [deck-card:] era grande demais: o
  // dedup do canvas não pode esperar a migração interna terminar.
  const [pendingSessionIds, setPendingSessionIds] = useState<Record<string, string>>({});
  // Called from EVERY frame that can carry the first sessionId for a local
  // key ('system', 'replay') — a no-op once the pair is already known, so a
  // chatty run's repeated 'replay' on every reconnect doesn't re-render the
  // canvas each time for nothing.
  const notePendingSessionId = useCallback((key: string, sessionId: string) => {
    if (key === sessionId) return;
    setPendingSessionIds((prev) => (prev[key] === sessionId ? prev : { ...prev, [key]: sessionId }));
  }, []);
  // sessionId (E, se a triagem re-rotear, também a chave REAL do thread — ver
  // 'triage' abaixo) -> {msgId, texto, sessionId ORIGINAL da janela do canvas}.
  // `sessionId` no valor sobrevive ao alias: uma entrada guardada sob a chave
  // roteada ainda sabe pra QUAL janela restaurar o texto.
  const pendingCanvasSend = useRef<Map<string, PendingCanvasSend>>(new Map());
  const pendingCanvasMsgId = useRef<Map<string, string>>(new Map()); // msgId -> sessionId original, só p/ o 'triage' achar o que aliasar
  // chave DE DISPLAY -> chave com que o SERVIDOR mantém o thread (o `t` que chega nos frames de run).
  // Numa sessão nova o servidor keyeia o run por "new-xxx" e NUNCA re-keyea; o cliente migra activeRef pro
  // sessionId real. Sem isto, o `stop` iria com o id real e o `threads.get()` do servidor daria miss → kill no-op.
  const serverKey = useRef<Record<string, string>>({});
  const activeRef = useRef('');
  const sessionsRef = useRef<Session[]>([]);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authBackoffUntil = useRef(0); // relay 4401: no immediate redial before this
  const rejectedToken = useRef(''); // the token the relay last answered 4401 to
  const lastRelayRefresh = useRef(0);
  const retryDelay = useRef(1500); // backoff exponencial, reset no connect bem-sucedido
  const heartbeat = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastRecvAt = useRef(0); // ts do último frame recebido (QUALQUER tipo): alimenta o watchdog de socket meio-aberto
  const connectRef = useRef<() => void>(() => {}); // aponta pro connect atual (o watchdog chama sem depender da ordem de declaração)
  // Token de auth (DR-011 Fase 2). Só é exigido quando o servidor tem COCKPIT_TOKEN
  // setado; aí uma conexão sem token (ou errado) volta com close code 4401 e a UI
  // pede o token. Guardado em ref pra o connect() ler o valor atual sem recriar o
  // callback (que reabriria o socket a cada digitação).
  const tokenRef = useRef<string>(loadPref<string>('auth.token', ''));
  const [authRequired, setAuthRequired] = useState(false);
  // Relay T3: a VPS pareada está atendendo? No loopback (sem relay) estes frames
  // nunca chegam — default true, senão o dashboard de pareamento apareceria à toa.
  // No modo relay default FALSE: só depois do agent-online é que o chrome aparece;
  // senão a tela de pareamento era pulada antes de a VPS confirmar que atende.
  const [agentOnline, setAgentOnline] = useState(!SUPABASE_ENABLED);

  useEffect(() => { sessionsRef.current = sessions; }, [sessions]);
  const threadsRef = useRef<Record<string, Message[]>>(threads);
  useEffect(() => { threadsRef.current = threads; }, [threads]);

  // Retorna se o frame realmente saiu: com WS fechado o descarte é silencioso, e
  // quem marca estado local condicionado ao envio (ex: opened) precisa saber.
  const send = useCallback((m: ClientMsg): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== ws.OPEN) return false;
    ws.send(JSON.stringify(m));
    return true;
  }, []);

  useClientVisibility(caps, send);

  useEffect(() => { const off = boxStore.subscribe(() => { const m = rosterMsg(); if (m) send(m); }); return () => { off(); }; }, [send]);

  // Domínios-folha: estado próprio, frames próprios e ações que só chamam `send`.
  // Nada aqui toca sessão/turno, então cada um vive num hook e o switch abaixo só
  // repassa o frame — `onMsg` devolve true quando reivindicou o tipo.
  useEffect(() => { setTtsSender(send); return () => setTtsSender(null); }, [send]);
  const dropsApi = useDrops(send);
  const vaultApi = useVault(send);
  const cronsApi = useCrons(send);
  const teamApi = useTeam(send);
  const blockersApi = useBlockers(send, boxStore.get().pref ?? null);
  const heldApi = useHeldMessages(send);
  const botFilesApi = useBotFiles(send);
  const deliverablesApi = useDeliverables(send);
  const agentHistoryApi = useAgentHistory(send);
  const deployWaitApi = useDeployWait(send, boxStore.get().pref ?? null, conn.ws === 'connected');
  const sessionFilesApi = useSessionFiles(send);
  const botComputerApi = useBotComputer(send);
  const teamWallApi = useTeamWall(send);
  const villagePanelApi = useVillagePanel(send);
  const villageRoundApi = useVillageRound(send);
  const grokUsageApi = useGrokUsage(send);
  const pointsApi = usePoints(send);
  const contextsApi = useContexts(send);
  const memoriesApi = useMemories(send);
  const skillsApi = useSkills(send);
  const graphsApi = useGraphs(send);
  const canvasApi = useCanvas(send);
  const plannerApi = usePlanner(send);
  const adminApi = useAdmin(send);
  const incidentsApi = useIncidents(send);
  const mcpsApi = useMcps(send);
  const claudeImportApi = useClaudeImport(send);
  const agentsApi = useAgents(send);
  const connectionsApi = useConnections(send);
  const probeApi = useProviderProbe(send);
  useEffect(() => { Object.assign(migratedTo.current, botAliases(teamApi.bots, migratedTo.current)); }, [teamApi.bots]);
  // The alias needs the team before a server-side bot turn starts, not only once
  // /equipe is opened. Team frames are admin-only: a fellow asking would get an error.
  const { onTeamGet } = teamApi;
  const teamAllowed = caps?.role === 'admin' || caps?.role === 'root';
  useEffect(() => { if (teamAllowed && conn.ws === 'connected') onTeamGet(); }, [teamAllowed, conn.ws, onTeamGet]);
  // O onServer é um callback estável (o socket guarda a 1ª referência); ler os
  // handlers por ref evita recriá-lo — e reabrir o WS — a cada render.
  const leafHandlers = useRef<((m: ServerMsg) => boolean)[]>([]);
  leafHandlers.current = [blockersApi.onMsg, heldApi.onMsg, dropsApi.onMsg, vaultApi.onMsg, cronsApi.onMsg, teamApi.onMsg, botFilesApi.onMsg, deliverablesApi.onMsg, deployWaitApi.onMsg, agentHistoryApi.onMsg, sessionFilesApi.onMsg, botComputerApi.onMsg, teamWallApi.onMsg, villagePanelApi.onMsg, villageRoundApi.onMsg, grokUsageApi.onMsg, pointsApi.onMsg, contextsApi.onMsg, memoriesApi.onMsg, skillsApi.onMsg, graphsApi.onMsg, canvasApi.onMsg, plannerApi.onMsg, adminApi.onMsg, incidentsApi.onMsg, mcpsApi.onMsg, claudeImportApi.onMsg, agentsApi.onMsg, connectionsApi.onMsg, probeApi.onMsg, handleTtsMsg];
  // Domínios-folha que também entram na reconciliação de reconnect. Referências
  // estáveis (useCallback sobre `send`), então não recriam o `reconcile`.
  const { onUsageList } = adminApi;
  const { onSkillList } = skillsApi;
  const { onPointsGet } = pointsApi;
  // The ledger is root-only on the server: asking as admin/fellow only earns a
  // "sem permissão". Re-runs on every reconnect (conn.ws flips).
  const isRoot = caps?.role === 'root';
  useEffect(() => { if (isRoot && conn.ws === 'connected') onPointsGet(); }, [isRoot, conn.ws, onPointsGet]);
  const { onPlannerGet } = plannerApi;
  useEffect(() => { if (teamAllowed && conn.ws === 'connected') onPlannerGet(); }, [teamAllowed, conn.ws, onPlannerGet]);
  const { sync: syncBlockers } = blockersApi;
  useEffect(() => syncBlockers(teamAllowed, conn.ws === 'connected'), [syncBlockers, teamAllowed, conn.ws]);
  const { sync: syncHeld } = heldApi;
  useEffect(() => syncHeld(caps?.role === 'root', conn.ws === 'connected'), [syncHeld, caps?.role, conn.ws]);
  const { onGraphReconnect } = graphsApi;
  const { onCanvasReconnect } = canvasApi;

  // Re-abertura automática (reconnect, session-touched, reconciliação de busy):
  // preserva a visão escolhida. Traz sempre a última página; o mergeHistory com
  // keepOlder mantém a janela profunda que o usuário já paginou.
  const reopenMsg = useCallback((id: string): ClientMsg => (
    viewMode.current[id] === 'full'
      ? { t: 'open-full', sessionId: id }
      : { t: 'open', sessionId: id, chainOnly: viewMode.current[id] === 'chain' }
  ), []);
  touchReopenFire.current = (id: string) => {
    if (activeRef.current === id && !inFlight.current.has(id)) send(reopenMsg(id));
  };
  useEffect(() => () => touchReopen.current?.cancel(), []);

  // O card do bench vive fundo na árvore do markdown e precisa falar com o WS.
  useEffect(() => { setBenchSender(send); return () => setBenchSender(null); }, [send]);
  useEffect(() => { setPrsSender(send); return () => setPrsSender(null); }, [send]);

  const { term, onTermData, onTermReplay, onTermExit, onTerms, discovered: discoveredTerms, listTerms, reattach } = useTerminals(send);

  const updateThread = useCallback((key: string, fn: (prev: Message[]) => Message[]) => {
    setThreads((prev) => ({ ...prev, [key]: fn(prev[key] || []) }));
  }, []);

  const patchRunMsg = useCallback((key: string, fn: (blocks: Block[]) => Block[]) => {
    const mid = runMsg.current[key];
    if (!mid) return;
    updateThread(key, (prev) => prev.map((m) => (m.id === mid && m.role === 'assistant' ? { ...m, blocks: fn(m.blocks) } : m)));
  }, [updateThread]);

  // Ticker AO VIVO de tokens do turno (estilo terminal). O CLI só reporta usage no
  // fim, então estimamos a saída pelos chars que fazem streaming (~4 chars/token).
  // O número real do turno é carimbado na bolha no `done` (turnTokens).
  const bumpLiveTokens = useCallback((key: string, text: string) => {
    if (!text) return;
    liveCharsRef.current[key] = (liveCharsRef.current[key] || 0) + text.length;
    const est = liveTokens(Math.ceil(liveCharsRef.current[key] / 4), liveRealRef.current[key] ?? 0);
    setLiveTurn((l) => (l[key] === est ? l : { ...l, [key]: est }));
  }, []);

  // Turno encerrado (done/error/stop) sem o tool_result de uma ferramenta em voo:
  // o card ficaria girando "running" pra sempre. Marca as órfãs como encerradas.
  const reconcileTools = useCallback((key: string) => {
    updateThread(key, (prev) => prev.map((m) =>
      m.role === 'assistant'
        ? { ...m, blocks: m.blocks.map((b) => (b.type === 'tool' && b.tool.status === 'running' ? { type: 'tool', tool: { ...b.tool, status: 'error' as const } } : b)) }
        : m,
    ));
  }, [updateThread]);

  // Sessão local `new-xxx` ganha um uuid real do claude só no fim do 1º run.
  // Migrar a key local -> uuid evita que ela apareça DUPLICADA no sidebar quando
  // o `list` (reconnect) trouxer a mesma sessão já persistida no JSONL.
  // Migra-se no `done` (não no meio): assim nenhum delta/tool em voo (ainda
  // keyed por `new-xxx`) fica órfão.
  // Título que a sessão nova ainda não pode persistir: enquanto ela é `new-…` não
  // existe JSONL nem uuid, então o set-meta só sai quando a chave migra pro id real.
  const pendingTitle = useRef<Record<string, string>>({});
  // Ponte pro onSend, que é definido bem depois deste handler: a migração precisa
  // DISPARAR o prompt de retomada, não só deixá-lo no composer.
  const sendPromptRef = useRef<(text: string) => void>(() => {});

  // Chaves `new-` criadas por ESTE cliente (onNew). As demais foram adotadas de um
  // run que outro aparelho/aba começou — sem o history local do 1º turno.
  const ownNew = useRef(new Set<string>());

  const claimedByLocal = useCallback((): Map<string, string> => {
    const out = new Map<string, string>();
    for (const [k, v] of Object.entries(resumeId.current)) if (k.startsWith('new-') && !migratedTo.current[k]) out.set(v, k);
    return out;
  }, []);

  const migrateKey = useCallback((oldKey: string, newId: string) => {
    if (oldKey === newId || !oldKey.startsWith('new-')) return;
    // Idempotência: o servidor pode emitir `done` duas vezes p/ o mesmo turno.
    // Sem isto, o 2º done re-roda reconcileTools(oldKey) (recria threads[oldKey]
    // VAZIO) e re-migra, zerando o thread real — o chat some após o run.
    if (migratedTo.current[oldKey]) return;
    migratedTo.current[oldKey] = newId;
    // Usually already known (notePendingSessionId ran off 'system'/'replay'
    // well before this point) — set again here as a fallback for whatever
    // reconnect edge case skipped both of those frames.
    notePendingSessionId(oldKey, newId);
    resumeId.current[newId] = newId;
    delete resumeId.current[oldKey];
    // History já está local só se ESTE cliente criou a sessão (onNew) e viu o turno
    // desde o início. Sessão adotada (F5, outro aparelho) só tem o replay do turno:
    // re-busca o JSONL pra trazer o prompt e o que veio antes do replay.
    const own = ownNew.current.delete(oldKey);
    opened.current.delete(oldKey);
    if (own) opened.current.add(newId);
    else {
      opened.current.delete(newId);
      if (activeRef.current === oldKey && send(reopenMsg(newId))) opened.current.add(newId);
    }
    if (oldKey in lastActivity.current) { lastActivity.current[newId] = lastActivity.current[oldKey]; delete lastActivity.current[oldKey]; }
    // Sem migrar runStartRef, o efeito do cronômetro re-registra Date.now() na key
    // nova e o tempo decorrido do card zera no meio do 1º turno.
    if (oldKey in runStartRef.current) { runStartRef.current[newId] = runStartRef.current[oldKey]; delete runStartRef.current[oldKey]; }
    if (inFlight.current.has(oldKey)) { inFlight.current.delete(oldKey); inFlight.current.add(newId); }
    if (stopping.current.has(oldKey)) { stopping.current.delete(oldKey); stopping.current.add(newId); }
    // A chave de DISPLAY migra p/ o sessionId real, mas o servidor segue com o thread
    // keyeado por oldKey — preserva ESSE valor sob a nova chave de display p/ o `stop` acertar.
    serverKey.current[newId] = serverKey.current[oldKey] ?? oldKey;
    delete serverKey.current[oldKey];
    if (activeRef.current === oldKey) { activeRef.current = newId; setActiveIdState(newId); savePref('activeId', newId); }
    const move = <T,>(prev: Record<string, T>): Record<string, T> => moveKey(prev, oldKey, newId);
    setThreads(move);
    setPhases(move);
    setDrafts(move);
    setUsage(move);
    setTurnStats(move);
    setInterrupted(move);
    // The session's pinned model, its context meter model/age and its background
    // agents were left under `new-…`: the next turn after migration ran on the
    // default model (a different one if it changed meanwhile), and the meter lost
    // its [1m] denominator.
    if (oldKey in modelBySessionRef.current) { modelBySessionRef.current = moveKey(modelBySessionRef.current, oldKey, newId); setModelBySession(modelBySessionRef.current); }
    setUsageModel(move);
    setLastUsageAt(move);
    setBgAgents(move);
    if (oldKey in usageRef.current) { usageRef.current[newId] = usageRef.current[oldKey]; delete usageRef.current[oldKey]; }
    // Se o `list` já trouxe newId como linha persistida, renomear oldKey->newId
    // criaria DUAS linhas com o mesmo id. Renomeia a local e remove a duplicata
    // do servidor (a local carrega o estado em voo, então fica preferida).
    setSessions((prev) => dedupById(prev.map((s) => (s.id === oldKey ? { ...s, id: newId } : s))));
    // O baseline de "visto" também migra: senão a entrada `new-…` ficava órfã pra
    // sempre no `seen` persistido (mergeSeen preserva todo `new-`), vazando no
    // localStorage a cada sessão nova; e a sessão migrada perdia o baseline (re-badge).
    setSeen((prev) => {
      if (!(oldKey in prev)) return prev;
      const next = moveKey(prev, oldKey, newId);
      saveSeen(seenBox, next);
      return next;
    });
    // Anexo pendente também migra: um ack de upload em voo ainda aponta pra
    // `new-xxx` e gravaria numa key morta, sumindo do composer.
    movePendingAtts(oldKey, newId);
    for (const [cid, k] of uploadOrigin.current) if (k === oldKey) uploadOrigin.current.set(cid, newId);
    // Agora a sessão tem id real: persiste o título herdado da migração, senão o
    // próximo `list` sobrescreve com o derivado da 1ª fala (o prompt de retomada).
    const title = pendingTitle.current[oldKey];
    if (title) { delete pendingTitle.current[oldKey]; send({ t: 'set-meta', sessionId: newId, title }); }
  }, [send, reopenMsg, notePendingSessionId]);

  // Único caminho de troca de sessão ativa — todo caminho que mexia no activeRef
  // na mão (nova sessão, pulo pela notificação) esquecia de reidratar os anexos.
  const focusSession = useCallback((id: string) => {
    activeRef.current = id;
    setActiveIdState(id);
    const pend = loadPendingAtts(id);
    attachmentsRef.current = pend;
    setAttachments(pend);
    // Preview é transitório da sessão: trocar com o modal aberto deixava o anexo
    // da sessão anterior na tela da nova.
    setAttPreview(null);
  }, []);

  const [handoffBusy, setHandoffBusy] = useState(false);
  const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A resposta do handoff pode nunca chegar (socket cai, rate-limit/authz respondem
  // um `error` sem sessionKey). Sem destravar aqui o botão fica "Migrando…" até um
  // reload da página.
  const endHandoff = useCallback(() => {
    if (handoffTimer.current) { clearTimeout(handoffTimer.current); handoffTimer.current = null; }
    setHandoffBusy(false);
  }, []);

  const [funnelBusy, setFunnelBusy] = useState(false);
  const funnelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endFunnel = useCallback(() => {
    if (funnelTimer.current) { clearTimeout(funnelTimer.current); funnelTimer.current = null; }
    setFunnelBusy(false);
  }, []);

  const onNew = useCallback(() => {
    const id = newId('new-');
    ownNew.current.add(id);
    const s: Session = { id, title: 'Nova conversa', relative: 'agora', snippet: 'Sem mensagens ainda', mtime: Date.now(), hasTerminal: false, active: true };
    setSessions((prev) => [s, ...prev.map((x) => ({ ...x, active: false }))]);
    setThreads((prev) => ({ ...prev, [id]: [] }));
    focusSession(id);
    recordGameEvent({ type: 'session_new' });
    return id;
  }, [focusSession]);

  // Keyed by the new id: setDraft targets activeRef, which has not updated yet.
  const onNewWithDraft = useCallback((text: string) => {
    const id = onNew();
    setDrafts((d) => ({ ...d, [id]: text }));
    return id;
  }, [onNew]);

  const onServer = useCallback((msg: ServerMsg) => {
    for (const h of leafHandlers.current) if (h(msg)) return;
    switch (msg.t) {
      case 'mcp-servers': { setMcpServers(msg.servers); return; }
      case 'queue': {
        setQueue(msg.items.map((i) => ({ ...i, key: resolveKey(migratedTo.current, i.sessionKey) })));
        setQueuePausedState(msg.paused);
        setQueueReleaseAt(msg.releaseAt ?? 0);
        return;
      }
      // Recusa de uma AÇÃO da fila (furar a fila, rodar em paralelo). Vem separada
      // do `error` de propósito: aquele encerra o turno da sessão, e a fila só
      // enche COM turno rodando — recusar um disparo congelava a resposta em voo.
      case 'queue-error': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: `⚠️ ${msg.message}` }], error: true, notice: true }]);
        return;
      }
      // Servidor recusou o enfileiramento (fila cheia, prompt grande demais): o
      // composer já limpou o texto e a fila não ecoa bolha nenhuma — sem devolver
      // aqui, o prompt sumia igual ao furo do WS fechado.
      case 'queue-reject': {
        updateThread(msg.sessionKey, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: `⚠️ O item não entrou na fila: ${msg.message}. O texto voltou pro composer.` }], error: true, notice: true }]);
        const body = parseAttachments(msg.text).body;
        setDrafts((d) => ({ ...d, [msg.sessionKey]: d[msg.sessionKey] || body }));
        restorePendingAtts(msg.sessionKey);
        return;
      }
      // Gate de contexto recusou o turno antes do spawn. Mesma dívida do
      // queue-reject: o composer já limpou o texto e a bolha otimista já está na
      // tela esperando resposta. Sem isto o prompt some e a bolha fica órfã.
      case 'send-reject': {
        updateThread(msg.sessionKey, (prev) => {
          const semOrfa = msg.msgId ? prev.filter((m) => !(m.id === msg.msgId && m.role === 'user')) : prev;
          return [...semOrfa, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: `⚠️ ${msg.message}` }], error: true, notice: true }];
        });
        const body = parseAttachments(msg.text).body;
        setDrafts((d) => ({ ...d, [msg.sessionKey]: d[msg.sessionKey] || body }));
        restorePendingAtts(msg.sessionKey);
        inFlight.current.delete(msg.sessionKey);
        // A canvas prompt-bar send this key belongs to (e.g. the double-writer
        // guard, dispatch.ts 'send'): restore the text into that specific
        // window + toast, same as the 'error' case below.
        if (pendingCanvasSend.current.has(msg.sessionKey)) {
          const pendingEntry = pendingCanvasSend.current.get(msg.sessionKey)!;
          pendingCanvasSend.current.delete(msg.sessionKey);
          setCanvasSendError({ sessionId: pendingEntry.sessionId, text: pendingEntry.text, message: msg.message, at: Date.now() });
          toast(`Não deu pra mandar pra essa sessão: ${msg.message}`, { tone: 'error', durationMs: 6000 });
        }
        return;
      }
      // Fork de card do canvas (session-reuse.ts "fork"): forkId é o id REAL da
      // nova sessão, então useCanvasRoute pode ligar o card nela na hora — sem
      // esperar o próximo rebuild do grafo achar a edge marker-bound.
      case 'canvas-card-fork-ok': {
        setCanvasForkRuns((r) => ({ ...r, [msg.cardId]: { key: msg.forkId, at: Date.now() } }));
        return;
      }
      case 'canvas-card-fork-reject': {
        toast(`Não deu pra criar o fork: ${msg.message}`, { tone: 'error', durationMs: 6000 });
        return;
      }
      // Sem `error`: um aviso de erro por último acendia o banner "O turno falhou",
      // e reenviar dali batia no mesmo gate.
      case 'send-parked': {
        pendingAtts.current.delete(msg.sessionKey); // entrou na fila COM os anexos
        updateThread(msg.sessionKey, (prev) => {
          const semOrfa = msg.msgId ? prev.filter((m) => !(m.id === msg.msgId && m.role === 'user')) : prev;
          return [...semOrfa, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: `⏳ ${msg.message}` }] }];
        });
        inFlight.current.delete(msg.sessionKey);
        pendingCanvasSend.current.delete(msg.sessionKey);
        return;
      }
      case 'caps': {
        capsRef.current = msg.caps;
        setCaps(msg.caps);
        // Servidor revogou a capacidade (flag off / não-admin): força o toggle off
        // pra a UI não anunciar um bypass que o backend recusaria de qualquer jeito.
        if (!msg.caps.canBypass) { bypassRef.current = false; setBypass(false); }
        return;
      }
      case 'claude-auth': { setClaudeReady(msg.ready); send({ t: 'claude-account-get' }); return; }
      case 'claude-account': { setClaudeAccount(msg.account); return; }
      case 'agent-restarting': { markAgentRestarting(); return; }
      case 'agent-health': { boxHealthStore.applyHealth(msg.health); return; }
      case 'box-smoke': { boxHealthStore.applySmoke(msg as unknown as Record<string, unknown>); return; }
      case 'claude-login': { setClaudeLogin({ state: msg.state, url: msg.url, error: msg.error }); return; }
      case 'agent-online': { setAgentOnline(true); return; }
      case 'agent-offline': { setAgentOnline(false); return; }
      case 'sessions': {
        setSessions((prev) => mergeServerSessions(prev, msg.items, activeRef.current, claimedByLocal()));
        // Baseline: sessão vista pela 1ª vez entra no `seen` com o mtime atual
        // (não vira "atualizada" retroativamente). Só mtime que AVANÇA depois badgeia.
        setSeen((prev) => {
          const { next, changed } = mergeSeen(prev, msg.items, new Set([activeRef.current]));
          if (changed) saveSeen(seenBox, next);
          return changed ? next : prev;
        });
        setLoading(false);
        return;
      }
      case 'history': {
        setThreads((prev) => {
          const local = prev[msg.sessionId] ?? [];
          // `prepend` = página anterior pedida pelo "carregar antigas". Fora dela, o
          // frame é snapshot da última página: em "ver tudo" (full) o keepOlder segura
          // o que já foi paginado pra trás, senão o refresh encolhia a janela.
          const next = msg.prepend ? prependHistory(msg.messages, local) : mergeHistory(msg.messages, local, !!msg.full, runMsg.current[msg.sessionId]);
          return { ...prev, [msg.sessionId]: next };
        });
        resumeId.current[msg.sessionId] = msg.sessionId;
        if (msg.tokens) setUsage((u) => ({ ...u, [msg.sessionId]: msg.tokens! }));
        if (msg.model) setUsageModel((m) => ({ ...m, [msg.sessionId]: msg.model! }));
        // Estado corrente da lista de tarefas do ARQUIVO inteiro (pós-compact a
        // chain visível pode não ter nenhum snapshot) — alimenta o TaskTray.
        setSessionTodos((prev) => (msg.todos ? { ...prev, [msg.sessionId]: msg.todos } : prev));
        // `truncated` = ainda há conversa mais antiga além do que está na tela. Um
        // refresh em "ver tudo" traz só a última página e diria `true` mesmo se o
        // usuário já tivesse paginado até o começo — nesse caso o valor anterior é
        // que vale (o thread local é mais fundo que a página recebida).
        const deeper = !!msg.full && !msg.prepend && (threadsRef.current[msg.sessionId]?.length ?? 0) > msg.messages.length;
        setTruncated((t) => ({ ...t, [msg.sessionId]: deeper ? !!t[msg.sessionId] : !!msg.truncated }));
        return;
      }
      case 'live-elsewhere': { setLiveElsewhere(msg.sessionIds); return; }
      case 'busy': {
        // Snapshot autoritativo do servidor (envia no connect): quais keys têm
        // run vivo. Reconcilia o phases local — cobre sessões que ESTE cliente
        // não iniciou (run noturno, outra aba) e limpa keys que já terminaram.
        // The server keeps the key a run was born with (a resume or a queue drain
        // after migration still runs as `new-…`): resolve to the display key first,
        // or the live run looked dead here and a ghost `new-…` phase appeared.
        const keys = msg.keys.map((k) => resolveKey(migratedTo.current, k));
        const live = new Set(keys);
        {
          const seeded = seedRunStart(runStartRef.current, msg.startedAt, (k) => resolveKey(migratedTo.current, k));
          if (seeded) { runStartRef.current = seeded; setRunStart({ ...seeded }); }
        }
        // Reconcilia a guarda síncrona: descarta keys que ficaram presas (envio
        // enquanto desconectado nunca recebeu started/done) e marca as vivas.
        for (const k of [...inFlight.current]) if (!live.has(k)) inFlight.current.delete(k);
        // A stop whose `done` was lost with the socket: the turn is gone, so the
        // latch must go too — left set, it hid every later run of the session
        // (phase stayed idle, inFlight never set) until one of them closed.
        for (const k of [...stopping.current]) if (!live.has(k)) stopping.current.delete(k);
        // Não reviver sessão que o usuário acabou de parar: o kill leva até ~5s
        // (SIGTERM→SIGKILL) e o thread ainda consta vivo neste snapshot. Sem o
        // latch `stopping`, um 'busy' pós-stop (disparado a cada reconnect por
        // visibilidade/rede) re-acende inFlight+phase e o botão parar parece
        // não funcionar — a key limpa sozinha no 'done' do kill.
        for (const k of keys) if (!stopping.current.has(k)) inFlight.current.add(k);
        // Turno que FECHOU enquanto o browser esteve desconectado: o done nunca
        // chegou, então runMsg aponta pra uma bolha truncada — o próximo 'started'
        // reusaria essa bolha ("já em voo") e o turno novo streamaria dentro do
        // texto velho. Solta o ponteiro e invalida o cache pra re-puxar o final
        // perdido do history (a bolha truncada some no mergeHistory).
        for (const k of Object.keys(runMsg.current)) {
          if (live.has(k)) continue;
          delete runMsg.current[k];
          if (!k.startsWith('new-')) {
            opened.current.delete(k);
            if (activeRef.current === k && send(reopenMsg(k))) opened.current.add(k);
          } else if (resumeId.current[k] && !migratedTo.current[k]) {
            // A first turn whose `done` was lost: without it the key never migrated,
            // so the chat stayed `new-…` with a cut-off answer, and rename/handoff/
            // "ver tudo" refused the key. Migrate now, as `done` would have, and take
            // the re-fetch path even for our own session (its local history is short
            // of the end the lost frames carried).
            ownNew.current.delete(k);
            migrateKey(k, resumeId.current[k]);
          }
        }
        setPhases((p) => {
          const n = { ...p };
          for (const k of keys) if (n[k] !== 'streaming' && !stopping.current.has(k)) n[k] = 'thinking';
          for (const k of Object.keys(n)) {
            if (!live.has(k) && (n[k] === 'thinking' || n[k] === 'streaming')) n[k] = 'idle';
          }
          return n;
        });
        return;
      }
      case 'session-touched': {
        // Atividade de fora do app (claude no terminal): se a sessão está aberta
        // e sem run DESTE app, re-puxa o histórico (mergeHistory deduplica). Se o
        // usuário está na visão completa, re-puxa o full — o 'open' simples
        // revertia silenciosamente pro resumido com o botão preso em "mostrar resumido".
        // Self-heal cirúrgico (squad): inFlight preso com phase JÁ idle é estado
        // contraditório — o done/error foi processado (ou se perdeu num reconnect)
        // mas a key ficou órfã, deixando a sessão surda pra session-touched pra
        // sempre. Timeout por inatividade foi rejeitado: tool longa (build de 90s)
        // não emite frame nenhum e seria falso positivo matando run vivo.
        if (inFlight.current.has(msg.sessionId) && phasesRef.current[msg.sessionId] === 'idle') {
          inFlight.current.delete(msg.sessionId);
          stopping.current.delete(msg.sessionId);
        }
        if (activeRef.current === msg.sessionId && !inFlight.current.has(msg.sessionId)) {
          touchReopen.current ??= createReopenThrottle((id) => touchReopenFire.current(id));
          touchReopen.current.touch(msg.sessionId);
          // Escrita externa recente = turno do terminal em andamento: acende um
          // indicador no chat (estrelinha) que apaga 5s após a última escrita.
          setTerminalBusyId(msg.sessionId);
          if (extBusyTimer.current) clearTimeout(extBusyTimer.current);
          extBusyTimer.current = setTimeout(() => setTerminalBusyId(null), 5000);
        } else if (activeRef.current !== msg.sessionId) {
          // Sessão não-ativa: o thread cacheado ficou velho. Invalida o `opened`
          // pra próxima ativação re-pedir o history — sem isto mensagem mandada
          // pelo terminal só aparecia no F5, mesmo trocando de aba. Ativa+run em
          // voo fica de fora: invalidar ali faria o re-open do reconnect dropar a
          // bolha do stream (replay sem ts); o touch trailing pós-done já cobre.
          opened.current.delete(msg.sessionId);
        }
        return;
      }
      case 'user': {
        // Eco do servidor: o cliente que enviou já tem a bolha (add otimista) e
        // deduplica por id; uma 2ª aba/dispositivo não tem e anexa — é o que torna
        // a mensagem do usuário tempo-real entre clientes (antes só aparecia no F5).
        // Frame tardio keyed pelo `new-xxx` antigo é redirecionado p/ a key real
        // já migrada (senão recria um thread/linha fantasma).
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        lastActivity.current[key] = Date.now();
        updateThread(key, (prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, { id: msg.id, role: 'user', text: msg.text, ts: msg.ts }],
        );
        setSessions((prev) => prev.map((s) => (s.id === key ? { ...s, snippet: msg.text, relative: 'agora', mtime: Math.max(s.mtime, msg.ts ?? Date.now()), waiting: false } : s)));
        return;
      }
      case 'pane-delivered': {
        // Typed into a live tmux pane: no run, so no 'done' will clear the
        // latch onSend set. Release it and pull the transcript the pane writes.
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        inFlight.current.delete(key);
        stopping.current.delete(key);
        setPhases((p) => ({ ...p, [key]: 'idle' }));
        if (activeRef.current === key) send(reopenMsg(key));
        return;
      }
      case 'triage': {
        // Veredito da triagem (prompt enviado com o turno ocupado). Anexa o selo na
        // bolha do usuário correspondente. Em 'priority' o turno atual será morto e
        // substituído: solta o runMsg p/ o próximo 'started' criar um bubble novo
        // (senão o turno novo fundiria no bubble interrompido).
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        if (msg.msgId) {
          updateThread(key, (prev) =>
            prev.map((m) => (m.id === msg.msgId && m.role === 'user' ? { ...m, triage: { action: msg.action, reason: msg.reason } } : m)),
          );
          // A canvas send can get triaged onto a DIFFERENT live thread key than
          // its own sessionId (server-side resolveThreadKey, dispatch.ts 'send')
          // — this triage frame is the only place the client learns that real
          // key. Alias the pending entry under it too, so a LATER error/reject
          // broadcast under that key (not the original sessionId) still
          // correlates back to the canvas window (canvas review #593 item 2).
          aliasRoutedKey(pendingCanvasSend.current, pendingCanvasMsgId.current, msg.msgId, key);
        }
        if (msg.action === 'priority') delete runMsg.current[key];
        return;
      }
      case 'quick-answer': {
        // Subagente respondeu à parte (triagem 'answer'); bolha independente, não
        // toca o turno principal em andamento.
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        lastActivity.current[key] = Date.now();
        updateThread(key, (prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, { id: msg.id, role: 'assistant', blocks: [{ type: 'text', md: msg.text }], ts: msg.ts, quick: true }],
        );
        return;
      }
      // O servidor desistiu de retomar sozinho e explicou por quê. Vira bolha de
      // aviso + banner com o botão de retomada (um clique = `--resume` real).
      case 'resume-offer': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        serverKey.current[key] = msg.sessionKey;
        setResumeOffers((o) => addOffer(o, key, msg.reason, msg.message));
        updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: `⚠️ ${msg.message}` }], error: true }]);
        inFlight.current.delete(key);
        return;
      }
      case 'started': {
        // Frame tardio do turno antigo pode chegar keyed pelo `new-xxx` já migrado.
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        setResumeOffers((o) => clearOffer(o, key));
        pendingAtts.current.delete(key); // o turno subiu: os anexos foram consumidos
        serverKey.current[key] = msg.sessionKey; // chave real do thread no servidor (p/ o `stop`)
        lastActivity.current[key] = Date.now();
        inFlight.current.add(key);
        if (runMsg.current[key]) return; // já em voo (reconnect) — não duplica bubble
        const id = newId('a');
        runMsg.current[key] = id;
        // Carimba o modelo pedido na bolha desde já: sem isto o label caía no seletor
        // vivo e mudava retroativamente ao trocar de modelo. O 'done' refina pro efetivo.
        updateThread(key, (prev) => [...prev, { id, role: 'assistant', blocks: [], ts: msg.startedAt ?? Date.now(), ...(msg.model ? { model: msg.model } : {}) }]);
        setPhases((p) => ({ ...p, [key]: 'thinking' }));
        markSettled(key, false);
        // Início do turno: fixa a base de contexto pra medir o gasto AO VIVO deste
        // turno (delta) no indicador estilo terminal. Zera o contador exibido.
        turnBaseRef.current[key] = usageRef.current[key] || 0;
        liveCharsRef.current[key] = 0;
        liveRealRef.current[key] = 0;
        setLiveTurn((l) => ({ ...l, [key]: 0 }));
        return;
      }
      case 'replay': {
        // Reconnect mid-run (#10): snapshot autoritativo do turno em voo.
        // Reconstrói (ou sobrescreve) o bubble e segue recebendo deltas ao vivo.
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        serverKey.current[key] = msg.sessionKey; // chave real do thread no servidor (p/ o `stop`)
        // Idem 'busy': um 'replay' pós-stop (o servidor reemite o thread vivo a
        // cada reconnect) não pode re-acender uma sessão que o usuário parou —
        // reconstruímos a bolha abaixo, mas sem revalidar inFlight/phase.
        const revived = stopping.current.has(key);
        if (!revived) inFlight.current.add(key);
        // O reconnect pode ter perdido o frame 'system'/'done' que carregava o
        // sessionId — sem re-semear aqui o próximo envio ia sem resume e o claude
        // abria uma conversa NOVA ("é como se fosse um novo prompt").
        if (msg.sessionId) {
          resumeId.current[key] = msg.sessionId;
          notePendingSessionId(key, msg.sessionId);
          // F5/outro aparelho: sem a linha `new-` local, a sessão sumia do sidebar
          // até o fim do 1º turno (o `list` filtra o uuid reivindicado).
          if (key.startsWith('new-')) setSessions((prev) => adoptClaimedRow(prev, msg.sessionId!, key));
        }
        // Reload mid-run zera runStartRef e o efeito do cronômetro já cravou
        // Date.now() quando o 'busy' acendeu a key: o início do servidor vence.
        {
          const seeded = msg.startedAt ? seedRunStart(runStartRef.current, { [key]: msg.startedAt }) : null;
          if (seeded) { runStartRef.current = seeded; setRunStart({ ...seeded }); }
        }
        const blocks: Block[] = [];
        if (msg.thinking) blocks.push({ type: 'thinking', text: msg.thinking });
        if (msg.text) blocks.push({ type: 'text', md: msg.text });
        for (const t of msg.tools) blocks.push({ type: 'tool', tool: t });
        let mid = runMsg.current[key];
        if (!mid) { mid = newId('a'); runMsg.current[key] = mid; }
        const id = mid;
        // ts no bubble de replay: sem ele, mergeHistory (ts >= lastTs) descartava a
        // bolha do turno EM VOO quando o history/open chegava logo depois — F5 no meio
        // do turno apagava a resposta viva e silenciava os deltas seguintes (RP#8).
        const ts = msg.startedAt ?? Date.now();
        const stampModel = msg.model ? { model: msg.model } : {};
        updateThread(key, (prev) =>
          prev.some((m) => m.id === id)
            ? prev.map((m) => (m.id === id && m.role === 'assistant' ? { ...m, blocks, ts, ...stampModel } : m))
            : [...prev, { id, role: 'assistant', blocks, ts, ...stampModel }],
        );
        if (!revived) setPhases((p) => ({ ...p, [key]: blocks.some((b) => b.type === 'text') ? 'streaming' : 'thinking' }));
        return;
      }
      case 'system': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        if (msg.sessionId) {
          resumeId.current[key] = msg.sessionId;
          notePendingSessionId(key, msg.sessionId);
          // O `list` pode ter chegado antes deste frame e já ter trazido o uuid
          // como linha própria — some com ela; a local `new-` segue como a única.
          if (key.startsWith('new-')) setSessions((prev) => adoptClaimedRow(prev, msg.sessionId!, key));
        }
        return;
      }
      case 'slash-commands': {
        setSlashCommands(msg.items);
        savePref('slashCommands', msg.items);
        return;
      }
      case 'delta': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        serverKey.current[key] = msg.sessionKey;
        lastActivity.current[key] = Date.now();
        if (!stopping.current.has(key)) setPhases((p) => ({ ...p, [key]: 'streaming' }));
        markSettled(key, false);
        patchRunMsg(key, (b) => appendDelta(b, msg.text));
        bumpLiveTokens(key, msg.text);
        return;
      }
      case 'thinking': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        serverKey.current[key] = msg.sessionKey;
        lastActivity.current[key] = Date.now();
        if (!stopping.current.has(key)) setPhases((p) => ({ ...p, [key]: 'streaming' }));
        markSettled(key, false);
        patchRunMsg(key, (b) => appendThinking(b, msg.text));
        bumpLiveTokens(key, msg.text);
        return;
      }
      case 'tool': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        serverKey.current[key] = msg.sessionKey;
        lastActivity.current[key] = Date.now();
        if (!stopping.current.has(key)) setPhases((p) => ({ ...p, [key]: 'streaming' }));
        // Garante a bolha em voo: se um 'tool' chega antes do 'started' (ou o
        // started se perdeu), patchRunMsg descartaria o frame e o card — inclusive
        // o de AskUserQuestion — sumia. Cria a bolha pra o tool sempre anexar.
        if (!runMsg.current[key]) {
          const id = newId('a');
          runMsg.current[key] = id;
          updateThread(key, (prev) => [...prev, { id, role: 'assistant', blocks: [], ts: Date.now() }]);
        }
        patchRunMsg(key, (b) => upsertTool(b, msg.tool));
        const gameEvent = toolGameEvent(msg.tool);
        // A reconnect replays old tool frames long after the bus's short dedupe window.
        if (gameEvent && claimGameOnce(`pr:${gameEvent.key}`, new Date().toISOString().slice(0, 10))) recordGameEvent(gameEvent);
        return;
      }
      case 'rate': {
        setRate({ resetsAt: msg.resetsAt, status: msg.status });
        return;
      }
      case 'plan-usage': {
        setPlanUsage(msg.usage);
        setPlanBlockedUntil(msg.blockedUntil ?? null);
        setPlanReadAt(msg.readAt ?? null);
        setPlanNextReadAt(msg.nextReadAt ?? null);
        return;
      }
      case 'marathon': {
        setMarathon(new Set(msg.keys));
        return;
      }
      case 'models': {
        setModels(msg.models);
        const list = msg.models;
        if (!list.length) return;
        // Se um modelo (default ou de alguma sessão) ainda está num alias cru
        // (opus/sonnet/haiku) ou numa versão descontinuada, promove pra a concreta
        // mais recente da família — sem isto uma sessão esquecida num id
        // caro/depreciado (ex: opus-4-7 salvo há meses) seguiria queimando ~5x.
        const promote = (cur: string): string => promoteModel(list, cur);
        const nextDefault = promote(defaultModelRef.current);
        if (nextDefault !== defaultModelRef.current) {
          defaultModelRef.current = nextDefault;
          setDefaultModel(nextDefault);
          setPref(MODEL_KEY, nextDefault);
        }
        let changed = false;
        const nextMap: Record<string, string> = {};
        for (const [k, v] of Object.entries(modelBySessionRef.current)) {
          const p = promote(v);
          nextMap[k] = p;
          if (p !== v) changed = true;
        }
        if (changed) { modelBySessionRef.current = nextMap; setModelBySession(nextMap); }
        return;
      }
      case 'usage': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        usageRef.current[key] = msg.tokens;
        setUsage((u) => ({ ...u, [key]: msg.tokens }));
        if (msg.model) setUsageModel((m) => (m[key] === msg.model ? m : { ...m, [key]: msg.model! }));
        // Quando o prefixo desta sessão foi usado pela última vez. É o proxy de
        // temperatura do cache no cliente: o servidor decide pelo `ts` da amostra
        // no SQLite, gravada por ESTE mesmo evento, então os dois convergem.
        setLastUsageAt((m) => ({ ...m, [key]: Date.now() }));
        // `usage.tokens` é a janela de contexto. `turnTokens` é o gasto REAL do turno
        // até aqui (incl. cache): vira o piso do ticker ao vivo pra ele bater com o
        // terminal, em vez da estimativa por chars de saída (só centenas).
        if (msg.turnTokens && msg.turnTokens > 0) {
          liveRealRef.current[key] = msg.turnTokens;
          setLiveTurn((l) => ((l[key] ?? 0) >= msg.turnTokens! ? l : { ...l, [key]: msg.turnTokens! }));
        }
        return;
      }
      case 'compact': {
        // O CLI auto-compactou: a janela encolheu. Zera o medidor; o próximo turno
        // repopula com o tamanho real pós-compactação (DR-012). "Ver tudo" recupera
        // o pré-compactação — nada é perdido na verdade.
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        usageRef.current[key] = 0;
        turnBaseRef.current[key] = 0;
        liveCharsRef.current[key] = 0;
        liveRealRef.current[key] = 0; // senão o piso pré-compactação ressurge o ticker
        setUsage((u) => ({ ...u, [key]: 0 }));
        setLiveTurn((l) => ({ ...l, [key]: 0 }));
        // Divisor visível na thread (estilo Claude Code) marcando ONDE compactou —
        // inserido ANTES da bolha em voo pra não matar o render ao vivo do turno.
        updateThread(key, (prev) => insertCompact(prev, { id: `compact-${Date.now()}`, role: 'compact', trigger: msg.trigger, preTokens: msg.preTokens, kind: msg.kind, label: msg.label, ts: Date.now() }, runMsg.current[key]));
        return;
      }
      case 'session-summary': {
        setSessions((prev) => prev.map((s) => (s.id === msg.sessionId ? { ...s, summary: msg.summary } : s)));
        return;
      }
      case 'stats': {
        setStats(msg.stats);
        return;
      }
      case 'capacity': {
        const { live, cap, configCap, availMb } = msg;
        setCapacity((prev) => (prev && prev.live === live && prev.cap === cap && prev.configCap === configCap ? prev : { live, cap, configCap, availMb }));
        return;
      }
      case 'bgAgents': {
        const bgKey = resolveKey(migratedTo.current, msg.sessionKey);
        setBgAgents((b) => {
          if (msg.agents.length) return { ...b, [bgKey]: msg.agents };
          if (!(bgKey in b)) return b;
          const next = { ...b }; delete next[bgKey]; return next;
        });
        return;
      }
      case 'archived': {
        setArchived(msg.items.map((m) => metaToSession(m, false)));
        return;
      }
      case 'search-results': {
        if (msg.q === searchQ.current) setSearchResults(msg.items.filter((m) => !isCronPing(m)).map((m) => metaToSession(m, m.id === activeRef.current)));
        return;
      }
      case 'handoff-result': {
        endHandoff();
        if (!msg.ok) { toast(msg.error || 'não consegui migrar a sessão', { tone: 'error', durationMs: 8000 }); return; }
        // Sem semear o rascunho o chat novo nasce vazio e o slug do contexto só
        // existiria no toast — a migração não migraria nada de fato.
        const fresh = onNew();
        // O chat novo se chama pelo TRABALHO, não pela primeira fala: sem isto o
        // título virava "Retome o trabalho a partir do contexto handoff-2026…" em
        // toda migração e não dava pra distinguir uma sessão da outra.
        const title = msg.fromTitle?.trim() ? `${msg.fromTitle.trim()} (retomado)` : 'Sessão retomada';
        setSessions((prev) => prev.map((x) => (x.id === fresh ? { ...x, title } : x)));
        pendingTitle.current[fresh] = title;
        // E JÁ RODA. Deixar só o rascunho fazia o usuário abrir o card e apertar
        // enviar pra concluir uma migração que ele já tinha mandado fazer.
        sendPromptRef.current(`Retome o trabalho a partir do contexto \`${msg.contextId}\`.`);
        toast(`Contexto salvo em ${msg.contextId} — sessão arquivada`, { durationMs: 8000 });
        return;
      }
      case 'funnel-result': {
        endFunnel();
        if (!msg.ok) { toast(msg.error || 'não consegui afunilar as sessões', { tone: 'error', durationMs: 8000 }); return; }
        const n = msg.archived ?? 0;
        toast(msg.contextId ? `${n} sessões arquivadas — dossiê em ${msg.contextId}` : `${n} sessões vazias arquivadas`, { durationMs: 9000 });
        return;
      }
      case 'bench-bundle':
      case 'bench-error': {
        benchDispatch(msg);
        return;
      }
      case 'prs':
      case 'prs-detail':
      case 'prs-diff':
      case 'prs-session':
      case 'prs-merge-result': {
        prsDispatch(msg);
        return;
      }
      case 'uploaded': {
        const real: Attachment = { name: msg.name, path: msg.path, text: msg.text, s3url: msg.s3url, hash: msg.clientId ? uploadHashes.current.get(msg.clientId) : undefined };
        if (msg.clientId) uploadHashes.current.delete(msg.clientId);
        // uploadOrigin é in-memory e consumido no 1º ack; o sessionKey do servidor
        // cobre reload e ack repetido (mas pode ser a key pré-migração).
        const origin = (msg.clientId ? uploadOrigin.current.get(msg.clientId) : undefined)
          ?? (msg.sessionKey ? resolveKey(migratedTo.current, msg.sessionKey) : undefined);
        if (msg.clientId) uploadOrigin.current.delete(msg.clientId);
        // O ack pode chegar quando o usuário já trocou de sessão (upload demora). O
        // anexo pertence à sessão de ORIGEM do upload, não à ativa — senão a imagem
        // "vaza" pro chat aberto no momento. Origem ativa (ou desconhecida): reconcilia
        // o chip otimista in-place. Origem inativa: grava direto nos pendentes
        // persistidos dela, pra reaparecer no composer certo quando o usuário voltar.
        if (!origin || origin === activeRef.current) {
          const cur = attachmentsRef.current;
          const idx = msg.clientId ? cur.findIndex((a) => a.clientId === msg.clientId) : -1;
          // Chip otimista sumido = o usuário clicou no X enquanto subia. Cair no
          // append ressuscitava o anexo segundos depois e ele ia junto do próximo
          // prompt — o cancelamento tem que ganhar do ack que estava a caminho.
          if (idx < 0 && msg.clientId && removedUploads.current.has(msg.clientId)) { removedUploads.current.delete(msg.clientId); return; }
          setAtts(idx >= 0 ? cur.map((a, i) => (i === idx ? real : a)) : [...cur, real]);
        } else {
          addPendingAtt(origin, real);
        }
        return;
      }
      case 'attachment': {
        // Só preenche se o modal aberto ainda é o desse path — o usuário pode ter
        // fechado ou aberto outro anexo enquanto o conteúdo viajava pela WS.
        // No sucesso o servidor manda o nome original (sem o prefixo ts-hex do
        // disco) — preferimos ele; no erro vem o path cru, então fica o do chip.
        setAttPreview((prev) => (prev && prev.path === msg.path ? { ...prev, name: msg.error ? prev.name : msg.name, dataB64: msg.dataB64, error: msg.error } : prev));
        // Só resposta pedida pelo CHIP entra no cache de thumbnails (delete
        // retorna true). Abrir um pdf/vídeo grande no modal não pode poluir o
        // cache e expulsar as thumbs de imagem. Erro também não entra.
        if (thumbPending.current.delete(msg.path) && msg.dataB64 && !msg.error) {
          attThumbsRef.current = addThumb(attThumbsRef.current, msg.path, msg.dataB64);
          setAttThumbs(attThumbsRef.current);
        }
        return;
      }
      case 'term-data': {
        onTermData(msg.termId, msg.data);
        return;
      }
      case 'term-replay': {
        onTermReplay(msg.termId, msg.data);
        return;
      }
      case 'terms': {
        onTerms(msg.ids);
        break;
      }
      case 'term-exit': {
        onTermExit(msg.termId);
        return;
      }
      case 'settled': {
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        if (!stopping.current.has(key)) markSettled(key, true);
        return;
      }
      case 'done': {
        // `done` duplicado após a migração chega keyed pelo `new-xxx` antigo;
        // redireciona p/ o id real já migrado pra não tocar uma key órfã.
        const key = resolveKey(migratedTo.current, msg.sessionKey);
        // A `done` replayed after a reconnect finds no live turn here, so it never counts twice.
        const liveTurn = inFlight.current.has(key) || !!runMsg.current[key];
        const concurrent = inFlight.current.size;
        inFlight.current.delete(key);
        stopping.current.delete(key);
        markSettled(key, false);
        reconcileTools(key);
        // Carimba o modelo EFETIVO do turno na bolha (revela --fallback-model e
        // evita rotular bolhas antigas com o modelo atual ao trocar mid-thread).
        const aid = runMsg.current[key];
        if (aid && (msg.model || msg.costUsd !== undefined || msg.durationMs !== undefined || msg.turnTokens !== undefined)) {
          // Carimba modelo + stats do turno (gasto/tempo/tokens) na bolha pra
          // exibição discreta. stats só existe quando o result trouxe algum número.
          const stats = (msg.costUsd !== undefined || msg.durationMs !== undefined || msg.turnTokens !== undefined)
            ? { costUsd: msg.costUsd, durationMs: msg.durationMs, tokens: msg.turnTokens, inputTokens: msg.inputTokens, outputTokens: msg.outputTokens }
            : undefined;
          updateThread(key, (prev) => prev.map((m) => (m.id === aid && m.role === 'assistant' ? { ...m, ...(msg.model ? { model: msg.model } : {}), ...(stats ? { stats } : {}) } : m)));
        }
        delete runMsg.current[key];
        delete turnBaseRef.current[key];
        delete liveCharsRef.current[key];
        delete liveRealRef.current[key];
        setLiveTurn((l) => { if (!(key in l)) return l; const n = { ...l }; delete n[key]; return n; });
        setPhases((p) => ({ ...p, [key]: 'idle' }));
        if (msg.costUsd !== undefined || msg.durationMs !== undefined) {
          setTurnStats((t) => ({ ...t, [key]: { costUsd: msg.costUsd, durationMs: msg.durationMs, numTurns: msg.numTurns, model: msg.model } }));
        }
        const resumable = !!msg.endReason && (msg.endReason.includes('budget') || msg.endReason.includes('max_turns'));
        // error_shown: the engine already put the reason in the chat (ACP agents).
        if (msg.endReason && msg.endReason !== 'success' && msg.endReason !== 'error_shown') {
          const note = msg.endReason.includes('budget')
            ? `⚠️ Turno interrompido: teto de gasto atingido${msg.costUsd !== undefined ? ` ($${msg.costUsd.toFixed(3)})` : ''}.`
            : msg.endReason.includes('max_turns')
              ? '⚠️ Turno interrompido: limite de turnos atingido.'
              : `⚠️ Turno encerrado (${msg.endReason}).`;
          // Corte recuperável (budget/max_turns) → nota cinza + banner "Continuar".
          // Subtype de erro genuíno (error_during_execution etc.) → marca error
          // pra a UI oferecer "reenviar" em vez de só uma nota muda. (#307 cobre
          // só o exit code≠0 pós-result; o erro reportado pelo próprio result
          // ainda precisa do retry.)
          updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: note }], error: !resumable }]);
        }
        // Oferece "continuar" só em corte recuperável (budget/max_turns); limpa
        // o flag em qualquer outro encerramento pra não persistir uma oferta velha.
        setInterrupted((p) => {
          if (resumable) return { ...p, [key]: msg.endReason! };
          if (!(key in p)) return p;
          const n = { ...p }; delete n[key]; return n;
        });
        if (msg.sessionId) {
          resumeId.current[key] = msg.sessionId;
          migrateKey(key, msg.sessionId);
        }
        send({ t: 'usage-list' }); // atualiza o burn chip após cada turno
        send({ t: 'list' });       // mtime avança -> badge "atualizada" em sessão não-ativa
        // Stop do usuário também fecha o turno via 'done' (limpa o phase), mas é
        // interrupção deliberada — não notificar "turno concluído".
        if (msg.stopped) return;
        if (liveTurn) recordGameEvent({ type: 'turn_done', concurrent, key: `${key}:${msg.durationMs ?? ''}:${msg.turnTokens ?? ''}` });
        const id = msg.sessionId ?? key;
        notifyTurnDone(
          sessionsRef.current.find((s) => s.id === id || s.id === key)?.title ?? '',
          () => {
            focusSession(id);
            setSessions((prev) => prev.map((s) => ({ ...s, active: s.id === id })));
            if (id && !id.startsWith('new-') && !opened.current.has(id) && send(reopenMsg(id))) opened.current.add(id);
          },
          id,
        );
        return;
      }
      case 'error': {
        endHandoff();
        // Erro escopado a um turno (tem sessionKey) → encerra ESSE turno e mostra.
        // Erro sem key (top-level: authz negada, rate-limit) NÃO pode tocar o turno
        // ativo: o `delete runMsg.current` matava o ponteiro da bolha em voo e os
        // deltas seguintes eram descartados em patchRunMsg ("conectou mas não chega
        // resposta"). Keyless → só notifica, sem mexer no estado de nenhum run.
        const key = (msg.sessionKey && migratedTo.current[msg.sessionKey]) || msg.sessionKey;
        if (key) {
          if (inFlight.current.has(key) || runMsg.current[key]) recordGameEvent({ type: 'turn_error', key: `${key}:${msg.message}` });
          inFlight.current.delete(key);
          stopping.current.delete(key);
          reconcileTools(key);
          delete runMsg.current[key];
          delete turnBaseRef.current[key];
          delete liveCharsRef.current[key];
          delete liveRealRef.current[key];
          setLiveTurn((l) => { if (!(key in l)) return l; const n = { ...l }; delete n[key]; return n; });
          setPhases((p) => ({ ...p, [key]: 'idle' }));
          updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: `⚠️ ${msg.message}` }], error: true }]);
          // A canvas prompt-bar send this key belongs to, rejected server-side
          // (prompt too large, fila cheia): restore the text into that specific
          // window instead of it just vanishing (canvas review #593 item 4).
          const pendingEntry = pendingCanvasSend.current.get(key);
          if (pendingEntry) {
            pendingCanvasSend.current.delete(key);
            setCanvasSendError({ sessionId: pendingEntry.sessionId, text: pendingEntry.text, message: msg.message, at: Date.now() });
            toast(`Não deu pra mandar pra essa sessão: ${msg.message}`, { tone: 'error', durationMs: 6000 });
          }
          notifyTurnError(
            sessionsRef.current.find((s) => s.id === key)?.title ?? '',
            msg.message,
            () => {
              focusSession(key);
              setSessions((prev) => prev.map((s) => ({ ...s, active: s.id === key })));
            },
            key,
          );
        } else if (!notePrsRefusal(msg.denied)) {
          notifyTurnError(sessionsRef.current.find((s) => s.id === activeRef.current)?.title ?? '', msg.message);
        }
        return;
      }
    }
  }, [updateThread, patchRunMsg, migrateKey, claimedByLocal, reconcileTools, send, reopenMsg, onTermData, onTermReplay, onTermExit, onTerms, onNew, endHandoff, endFunnel, restorePendingAtts, notePendingSessionId]);

  const connect = useCallback(() => {
    // Fecha+neutraliza o socket anterior ANTES de abrir outro. Sem isto, sockets
    // antigos ainda OPEN seguem com onmessage→onServer ativos: cada frame do relay
    // é processado 1× por socket vivo (terminal e deltas TRIPLICAM). E o onclose de
    // um socket velho dispararia outro connect, acumulando ainda mais.
    const prev = wsRef.current;
    if (prev) {
      prev.onopen = prev.onmessage = prev.onerror = null;
      prev.onclose = null;                       // o velho não re-agenda reconnect
      try { prev.close(); } catch { /* noop */ }
    }
    if (heartbeat.current) { clearInterval(heartbeat.current); heartbeat.current = null; }
    setConn((c) => ({ ...c, ws: 'reconnecting', sse: 'reconnecting' }));
    recordConnEvent('dial', { relay: SUPABASE_ENABLED, box: !!boxStore.get().pref });
    let ws: WebSocket;
    const dialRelay = () => {
      const box = boxStore.get().pref ?? undefined;
      return new SealedSocket(box ? withBox(wsBase(), box) : wsBase(), tokenRef.current, { box, main: true }) as unknown as WebSocket;
    };
    // Relay mode: the socket only opens once a sealed channel to this account's
    // pinned agent exists (T5); the loopback backend has no relay in between.
    try { ws = SUPABASE_ENABLED ? dialRelay() : new WebSocket(wsUrlWithToken(tokenRef.current)); } catch { scheduleRetry(); return; }
    wsRef.current = ws;

    // Guarda de geração: só o socket ATUAL (wsRef.current) reage. Um evento tardio
    // de um socket que já foi substituído não pode mexer no estado nem reconectar.
    const isCurrent = () => wsRef.current === ws;
    ws.onopen = () => {
      if (!isCurrent()) return;
      recordConnEvent('open');
      retryDelay.current = 1500; // reconectou — zera o backoff
      setAuthRequired(false); // token válido (ou gate desligado)
      // Pedidos de thumb que morreram com o socket anterior podem re-pedir.
      for (const p of thumbPending.current) thumbRequested.current.delete(p);
      thumbPending.current.clear();
      setConn({ ws: 'connected', sse: 'connected' });
      onGraphReconnect();
      onCanvasReconnect();
      reconcile();
      // Watchdog de socket meio-aberto (o "chat para e só volta com F5"): no desktop,
      // aba visível, um socket que morre sem FIN (relay/NAT/idle-timeout) NÃO dispara
      // onclose, visibilitychange nem online — nada reconectava. Aqui, a cada tick,
      // mandamos um ping e checamos o silêncio: um socket vivo recebe stats a cada 2s,
      // então HEARTBEAT_STALE_MS sem NENHUM frame = link morto → força socket novo
      // (o único jeito de destravar sem F5). Não depende do relay ecoar o pong — a
      // decisão é por "recebeu algo?", e o pong é só o nudge extra.
      lastRecvAt.current = Date.now();
      if (heartbeat.current) clearInterval(heartbeat.current);
      heartbeat.current = setInterval(() => {
        if (!isCurrent()) { if (heartbeat.current) { clearInterval(heartbeat.current); heartbeat.current = null; } return; }
        if (Date.now() - lastRecvAt.current > HEARTBEAT_STALE_MS) {
          retryDelay.current = 1500;
          if (retry.current) { clearTimeout(retry.current); retry.current = null; }
          connectRef.current();
          return;
        }
        try { ws.send(JSON.stringify({ t: 'ping' })); } catch { /* socket indo embora */ }
      }, HEARTBEAT_MS);
    };
    ws.onmessage = (ev) => {
      if (!isCurrent()) return;
      lastRecvAt.current = Date.now(); // qualquer frame (incl. pong) prova o socket vivo
      let m: ServerMsg;
      try { m = JSON.parse(String(ev.data)) as ServerMsg; } catch { return; }
      onServer(m);
    };
    ws.onclose = (ev) => {
      if (!isCurrent()) return;
      recordClose(ev.code, ev.reason);
      // The retry schedule owns reconnection from here. A heartbeat left running
      // redialed on its own ~40s later, even after a 4401 had put up the token gate.
      if (heartbeat.current) { clearInterval(heartbeat.current); heartbeat.current = null; }
      setConn({ ws: 'down', sse: 'down' });
      // 4400 = the saved box id is not valid for this account: forget it (the key={box} remount redials unbound).
      if (ev.code === 4400 && SUPABASE_ENABLED) boxStore.dropPref();
      failAllBenchPending();
      failAllPrsPending();
      endHandoff();
      // 4401 = the identity was refused. Loopback: wrong/missing token, show the
      // token gate and stop. Relay: see onAuthClose — refresh and retry slowly.
      // Any other code = network drop → backoff.
      if (ev.code === 4401) {
        setAuthRequired(true);
        if (onAuthClose(SUPABASE_ENABLED) === 'refresh-and-retry') {
          const now = Date.now();
          authBackoffUntil.current = now + RELAY_AUTH_RETRY_MS;
          rejectedToken.current = tokenRef.current;
          if (shouldRefreshSession(lastRelayRefresh.current, now)) {
            lastRelayRefresh.current = now;
            void supabase?.auth.refreshSession().catch(() => {});
          }
          if (retry.current) clearTimeout(retry.current);
          retry.current = setTimeout(() => { retry.current = null; authBackoffUntil.current = 0; connectRef.current?.(); }, RELAY_AUTH_RETRY_MS);
        }
        return;
      }
      if (ev.code === TOKEN_EXPIRED_CLOSE) window.dispatchEvent(new Event(TOKEN_EXPIRED_EVENT));
      // 1009 = frame grande demais (ex: anexo que estourou o maxPayload de um hop).
      // O socket caía e reconectava sem explicação (parecia queda de rede em loop).
      // Mostra erro claro e reconecta pra restaurar (o frame ofensor não é reenviado).
      if (ev.code === 1009) {
        const key = activeRef.current;
        // O frame que estourou era o upload inline (fallback WS) — tira o chip preso
        // em "uploading" senão o spinner roda pra sempre.
        if (attachmentsRef.current.some((a) => a.uploading)) {
          attachmentsRef.current = attachmentsRef.current.filter((a) => !a.uploading);
          setAttachments(attachmentsRef.current);
        }
        if (key) updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: '⚠️ Arquivo grande demais para enviar pela conexão — anexe um arquivo menor.' }], error: true, notice: true }]);
      }
      scheduleRetry();
    };
    ws.onerror = () => { if (isCurrent()) { try { ws.close(); } catch { /* noop */ } } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send, onServer, reattach, onGraphReconnect, onCanvasReconnect]);
  connectRef.current = connect;

  const scheduleRetry = useCallback(() => {
    if (retry.current) return;
    // Backoff exponencial (1.5s → 30s): no wake-from-sleep com Tailscale flapando,
    // um retry fixo de 1.5s vira tempestade de full-scans (list + archived +
    // usage, cada um varrendo o diretório de sessões e o SQLite síncrono).
    const delay = retryDelay.current;
    retryDelay.current = Math.min(delay * 2, 30_000);
    // connectRef, not the first render's connect: this callback is created once.
    retry.current = setTimeout(() => { retry.current = null; connectRef.current(); }, delay);
  }, []);

  // Re-lê o estado durável no (re)connect: sem isto um blip de socket (aba
  // suspensa no mobile, wake-from-sleep) deixa o app com listas/uso velhos até um
  // F5. O `sync` força o servidor a reemitir busy/rate/plan-usage/models (frames
  // que o CLI só manda durante um run) sem depender de eventos perdidos.
  const reconcile = useCallback(() => {
    send({ t: 'list' });
    const roster = rosterMsg();
    if (roster) send(roster);
    send({ t: 'list-archived' });
    send({ t: 'sync' });       // reemite o estado durável fresco (busy/rate/plan/models)
    send({ t: 'queue-get' });  // fila estacionada do servidor (drena com quota liberada)
    onUsageList();
    onSkillList();  // popula o seletor de skills do composer
    // Re-abre a sessão ativa SEMPRE (não só se nunca abriu): um turno que terminou
    // enquanto o WS esteve fechado perdeu os deltas finais + o 'done' — sem re-puxar
    // o history a resposta ficava congelada no meio da frase pra sempre ("o agente
    // parou de me responder"). mergeHistory deduplica, então o re-open é barato e
    // idempotente; respeita a visão completa pra não reverter pro resumido.
    const act = activeRef.current;
    // Every other cached thread may be stale too: writes made while the socket was
    // down (another device, deckctl, the terminal) sent session-touched frames
    // this tab never got, and `opened` kept the next activation from fetching.
    // Clearing it makes the next visit to each session re-fetch (mergeHistory
    // keeps a live bubble, so a background run's stream isn't dropped).
    for (const k of [...opened.current]) if (k !== act) opened.current.delete(k);
    if (act && !act.startsWith('new-') && send(reopenMsg(act))) opened.current.add(act);
    reattach();
  }, [send, reattach, reopenMsg, onUsageList, onSkillList]);

  // Reconexão proativa (visibilidade/rede): não espera o backoff. Socket morto em
  // silêncio (mobile) reabre na hora; socket vivo só reconcilia o estado durável.
  // "Vivo" é por frame recebido, não por readyState: voltando do background o
  // socket meio-aberto ainda diz OPEN, o reconcile() sai por ele sem erro nem
  // resposta, e o watchdog só derrubava ~30s depois. Um socket de verdade recebe
  // stats a cada 2s — 5s mudo já é morto.
  // `force` (the "Reconectar agora" button): always a fresh socket, no backoff and
  // no 4401 wait. Redialing with a token the relay already refused was a silent
  // no-op (same 4401 at once), so that case refreshes the session first.
  const reconnectNow = useCallback((opts?: { force?: boolean }) => {
    retryDelay.current = 1500;
    const force = opts?.force === true;
    const ws = wsRef.current;
    const alive = ws && ws.readyState === ws.OPEN && Date.now() - lastRecvAt.current <= 5_000;
    if (alive && !force) { reconcile(); return; }
    if (retry.current) { clearTimeout(retry.current); retry.current = null; }
    if (force) {
      recordConnEvent('manual_reconnect', { authBackoff: authBackoffUntil.current > Date.now() });
      authBackoffUntil.current = 0;
      if (SUPABASE_ENABLED && supabase && tokenRef.current && rejectedToken.current === tokenRef.current) {
        setConn((c) => ({ ...c, ws: 'reconnecting', sse: 'reconnecting' }));
        lastRelayRefresh.current = Date.now();
        // A new token reaches submitToken (onAuthStateChange), which dials itself.
        void supabase.auth.refreshSession().catch(() => {}).finally(() => {
          if (rejectedToken.current === tokenRef.current) connectRef.current();
        });
        return;
      }
    }
    connect();
  }, [connect, reconcile]);

  // Login: guarda o token e reconecta na hora com ele. Chamado pelo gate de auth e
  // por todo onAuthStateChange do Supabase. Se o token não mudou e já existe um
  // socket vivo, não derruba a conexão à toa — senão o SIGNED_IN inicial (mesmo
  // token já persistido) fecharia o socket ainda CONNECTING ("closed before
  // established") e o TOKEN_REFRESHED periódico reconectaria sem necessidade.
  const submitToken = useCallback((token: string) => {
    const t = token.trim();
    if (tokenUnchangedAndLive(t, tokenRef.current, wsRef.current?.readyState)) return;
    tokenRef.current = t;
    savePref('auth.token', t);
    setAuthRequired(false);
    retryDelay.current = 1500;
    const backingOff = !dialOnTokenChange(t, rejectedToken.current, authBackoffUntil.current, Date.now());
    if (retry.current && !backingOff) { clearTimeout(retry.current); retry.current = null; }
    // Derruba o socket anterior NEUTRALIZANDO o onclose antes — senão o close
    // dispara scheduleRetry e reabre uma conexão com a credencial recém-trocada
    // (no sign-out, vazia), gerando churn de reconnect-rejeitado.
    const prev = wsRef.current;
    if (prev) {
      prev.onopen = prev.onmessage = prev.onerror = prev.onclose = null;
      try { prev.close(); } catch { /* noop */ }
      wsRef.current = null;
    }
    // Sign-out no modo relay (token vazio): fica desconectado, não rediscar — o
    // relay rejeitaria sem credencial e o gate de login assume.
    if (SUPABASE_ENABLED && !t) {
      // Signed out: a pending 4401 retry must not dial without credentials.
      if (retry.current) { clearTimeout(retry.current); retry.current = null; }
      authBackoffUntil.current = 0;
      setConn({ ws: 'down', sse: 'down' });
      return;
    }
    // During a 4401 backoff the pending retry dials with the rejected token.
    if (backingOff) return;
    authBackoffUntil.current = 0;
    connect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connect]);

  useEffect(() => {
    // Com Supabase ligado (relay), só disca depois que o login alimentar o token —
    // conectar antes manda um socket sem credencial pro relay, que o derruba na hora
    // e gera o churn de reconnect. submitToken (via onAuthStateChange) chama connect()
    // assim que a sessão resolve. No loopback (Supabase off) conecta de cara como sempre.
    if (!(SUPABASE_ENABLED && !tokenRef.current)) connect();
    return () => {
      if (retry.current) clearTimeout(retry.current);
      if (heartbeat.current) clearInterval(heartbeat.current);
      if (extBusyTimer.current) clearTimeout(extBusyTimer.current);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setActiveId = useCallback((id: string) => {
    focusSession(id);
    // Sessão real (não rascunho local) vira a última ativa — sobrevive ao F5.
    if (id && !id.startsWith('new-')) savePref('activeId', id);
    setSessions((prev) => prev.map((s) => ({ ...s, active: s.id === id })));
    if (id && !id.startsWith('new-') && !opened.current.has(id) && send(reopenMsg(id))) opened.current.add(id);
  }, [send, focusSession, reopenMsg]);

  // A bot has one thread. Before its first turn there is no session yet, so it
  // gets a fixed `new-bot-<id>` draft key that migrateKey carries over to the real
  // sessionId exactly like any new chat; the server binds that id to the bot.
  const onOpenBot = useCallback((botId: string, sessionId: string | undefined, title: string) => {
    const draft = botDraftKey(botId);
    // The server binds the session on the turn's first frame, but the draft only
    // migrates at `done`: switching to the sessionId mid-turn would drop the live bubble.
    const draftLive = !migratedTo.current[draft] && (threadsRef.current[draft]?.length ?? 0) > 0;
    const target = migratedTo.current[draft] ?? (draftLive ? draft : sessionId ?? draft);
    if (target === draft) {
      if (!(draft in threadsRef.current)) { ownNew.current.add(draft); setThreads((prev) => ({ ...prev, [draft]: [] })); }
      setSessions((prev) => prev.some((x) => x.id === draft)
        ? prev.map((x) => ({ ...x, active: x.id === draft }))
        : [{ id: draft, title, relative: 'agora', snippet: 'Sem mensagens ainda', mtime: Date.now(), hasTerminal: false, active: true }, ...prev.map((x) => ({ ...x, active: false }))]);
      focusSession(draft);
      return;
    }
    // A long-lived bot thread can fall off the recent-sessions window; without a
    // row the chat panel has no session to render.
    setSessions((prev) => prev.some((x) => x.id === target)
      ? prev
      : [{ id: target, title, relative: '', snippet: '', mtime: 0, hasTerminal: false, active: false }, ...prev]);
    setActiveId(target);
  }, [focusSession, setActiveId]);

  // Congela na sessão o modelo com que o turno REALMENTE roda. Sem isto, uma
  // conversa que herdou o default (sem override próprio) segue derivando o rótulo
  // do defaultModel mutável — e trocar a versão em OUTRA conversa reetiqueta um
  // turno em andamento (ex.: um turno sonnet passa a exibir "Fable 5").
  // Pin salvo em localStorage sobrevive ao deploy: uma sessão que ficou pinada num
  // `[1m]` continuaria nele mesmo com o modelo já fora do seletor, e o servidor
  // recusaria o argv (validModel) com o pin ainda gravado. Normaliza na leitura —
  // é o único ponto por onde todo envio passa.
  const pinSessionModel = useCallback((key: string): string => {
    const chosen = stripLongContext(resolveSessionModel(modelBySessionRef.current[key], threadsRef.current[key], defaultModelRef.current));
    if (modelBySessionRef.current[key] !== chosen) {
      modelBySessionRef.current = { ...modelBySessionRef.current, [key]: chosen };
      setModelBySession(modelBySessionRef.current);
    }
    return chosen;
  }, []);

  // Shared by onSend and onSendTo (the canvas prompt bar): builds the EXACT
  // same 'send' wire payload for a session, whatever session it targets —
  // same bypass/skills/mcps/effort/model resolution, so a prompt sent from
  // the canvas can never drift from what the main composer would have sent
  // for the same text (canvas review #593). The actual resolution logic is a
  // pure function (src/cockpit/send-wire.ts) so it's unit-testable without
  // mounting this whole hook; this wrapper just supplies the live refs.
  const buildSendWire = useCallback((sessionKey: string, resumeIdFor: string | undefined, text: string, msgId: string, modeOverride?: PermMode, auto?: boolean, allowWorkflow?: boolean): ClientMsg => buildSendWirePure(
    {
      canBypass: !!capsRef.current?.canBypass, bypassOn: bypassRef.current,
      selectedSkills: selectedSkillsRef.current, selectedMcps: selectedMcpsRef.current,
      mode: modeRef.current, effort: effortRef.current,
    },
    sessionKey, resumeIdFor, text, msgId, pinSessionModel(sessionKey), modeOverride, auto, allowWorkflow,
  ), [pinSessionModel]);

  // auto=true marca envio de automação (flush da fila do cliente): o servidor
  // estaciona autos enquanto a sessão aguarda resposta de AskUserQuestion.
  const onSend = useCallback((text: string, modeOverride?: PermMode, auto?: boolean, allowWorkflow?: boolean): boolean => {
    // A fresh install has no session at all: the composer is on screen, so the
    // first message opens one instead of vanishing with the cleared composer.
    const key = activeRef.current || onNew();
    // WS fechado: send() descartaria em silêncio DEPOIS do trabalho otimista —
    // bolha na tela, composer limpo e o servidor nunca recebeu nada. Guard antes
    // de qualquer mutação: avisa e devolve o texto pro composer.
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: '⚠️ Sem conexão com o servidor — a mensagem não foi enviada. O texto voltou pro composer; tente de novo quando reconectar.' }], error: true, notice: true }]);
      // O submit do composer chama setValue('') logo após onSend; o microtask
      // re-despacha o restore por último, senão o texto restaurado era apagado.
      queueMicrotask(() => setDrafts((d) => ({ ...d, [key]: d[key] || text })));
      return false;
    }
    // Turno em voo: NÃO bloqueia mais. O servidor tria o prompt (esperar/responder/
    // prioridade/juntar) — ver routeSend. A bolha do usuário entra otimista e o
    // 'started' do próximo turno (ou da prioridade) cria o bubble do assistente.
    if (!auto) recordGameEvent({ type: 'message_sent' });
    const busy = inFlight.current.has(key);
    if (!busy) inFlight.current.add(key);
    stopping.current.delete(key); // novo prompt nesta sessão cancela o latch de stop
    requestNotifyPermission(); // 1ª vez: pede permissão (gesto do usuário)
    // Só anexos JÁ confirmados entram no prompt — um chip 'uploading' tem path
    // temporário (clientId) que o agente não conseguiria abrir.
    const atts = attachmentsRef.current.filter((a) => !a.uploading);
    // Anexos viram refs de path no início do prompt; o agente abre via Read. Pra
    // .docx (binário que o Read não parseia) o texto extraído vai inline logo após
    // o ref — o agente recebe o conteúdo direto e o chip segue no .docx original.
    const wire = encodeAttachments(atts, text);
    // Amarrados a ESTE envio até o servidor aceitar: uma recusa devolve os chips
    // junto do texto em vez de perder o arquivo.
    // Sempre grava (mesmo vazio): um envio sem anexo tem que APAGAR o registro do
    // envio anterior, senão uma recusa dele devolveria anexos de outro prompt.
    pendingAtts.current.set(key, atts);
    if (atts.length) { noteSent(key, atts); setAtts([]); }
    setInterrupted((p) => { if (!(key in p)) return p; const n = { ...p }; delete n[key]; return n; });
    // Add otimista (feedback instantâneo, sem round-trip). O servidor ecoa esta
    // mensagem com o MESMO msgId pra todos os clientes; este aqui deduplica por id.
    const msgId = newId('u');
    // Bolha otimista usa o texto decorado (com linhas `[anexo:]`): parseAttachments
    // mostra os chips na hora, igual ao reload do JSONL. Com `text` limpo os anexos
    // só apareciam após F5.
    updateThread(key, (prev) => [...prev, { id: msgId, role: 'user', text: wire, ts: Date.now() }]);
    // Bump do mtime junto do 'agora': o group-by-recency ordena/agrupa só por mtime.
    // Sem isto o card mostrava "agora" mas ficava no balde/posição velha até um F5.
    setSessions((prev) => prev.map((s) => (s.id === key ? { ...s, snippet: text, relative: 'agora', mtime: Date.now(), waiting: false } : s)));
    setDrafts((d) => ({ ...d, [key]: '' }));
    send(buildSendWire(key, resumeId.current[key], wire, msgId, modeOverride, auto, allowWorkflow));
    return true;
  }, [send, updateThread, buildSendWire, noteSent, onNew]);
  const onApproveWorkflow = useCallback((text: string) => onSend(text, undefined, undefined, true), [onSend]);
  // Fecha a ponte usada pelo handoff-result (declarado acima do onSend).
  sendPromptRef.current = onSend;

  // Canvas orchestrator: a fresh chat, titled by the work and already running,
  // the same way a handoff seeds its successor. The caller stays on its route.
  const onLaunchAgent = useCallback((prompt: string, title: string) => {
    const fresh = onNew();
    const t = title.trim().slice(0, 120) || 'Agente do canvas';
    setSessions((prev) => prev.map((x) => (x.id === fresh ? { ...x, title: t } : x)));
    pendingTitle.current[fresh] = t;
    // WS fechado: onSend já mostrou o aviso e devolveu o texto pro composer da
    // sessão nova (vazia) — o card não pode se comportar como se tivesse disparado.
    if (!onSend(prompt)) return null;
    return fresh;
  }, [onNew, onSend]);

  // Fila ESTACIONADA (servidor): enfileira p/ drenar quando a quota liberar, mesmo
  // com o browser fechado. Espelha os mesmos params de fio do onSend. O agente
  // dispara cada item ao ficar ocioso + sob a quota — ver server/ws/parked.ts.
  const queueAdd = useCallback((text: string) => {
    const key = activeRef.current;
    if (!key) return;
    // Mesmo furo do onSend, e pior aqui: a fila não ecoa bolha nenhuma, então o
    // descarte do send() com WS fechado sumia com o texto sem deixar rastro — o
    // item nunca chegava ao parked.json e a fila parecia travada.
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: '⚠️ Sem conexão com o servidor — o item não entrou na fila. O texto voltou pro composer; tente de novo quando reconectar.' }], error: true, notice: true }]);
      queueMicrotask(() => setDrafts((d) => ({ ...d, [key]: d[key] || text })));
      return;
    }
    // Os anexos confirmados são amarrados A ESTE item da fila (mesmo encode do onSend)
    // e limpos na hora — senão a imagem vazava pro primeiro prompt que drenasse.
    const atts = attachmentsRef.current.filter((a) => !a.uploading);
    const wire = encodeAttachments(atts, text);
    // Sempre grava (mesmo vazio): um envio sem anexo tem que APAGAR o registro do
    // envio anterior, senão uma recusa dele devolveria anexos de outro prompt.
    pendingAtts.current.set(key, atts);
    if (atts.length) { noteSent(key, atts); setAtts([]); }
    const bypassWire = capsRef.current?.canBypass && bypassRef.current ? true : undefined;
    const skillsWire = selectedSkillsRef.current.length ? selectedSkillsRef.current : undefined;
    const mcpsWire = selectedMcpsRef.current.length ? selectedMcpsRef.current : undefined;
    // pinSessionModel, não o pin cru: um `[1m]` salvo em localStorage sobrevive ao
    // deploy, o servidor descarta o argv inválido em silêncio (validModel) e o item
    // rodava no modelo da conta sem ninguém avisar. Mesmo normalizador do onSend.
    send({ t: 'queue-add', sessionKey: key, sessionId: resumeId.current[key], text: wire, mode: modeRef.current, model: pinSessionModel(key), effort: effortRef.current, bypass: bypassWire, skills: skillsWire, mcps: mcpsWire });
  }, [send, updateThread, noteSent, pinSessionModel]);
  const queueRemove = useCallback((sessionKey: string, id: string) => { send({ t: 'queue-remove', sessionKey, id }); }, [send]);
  const queueEdit = useCallback((sessionKey: string, id: string, text: string) => { send({ t: 'queue-edit', sessionKey, id, text }); }, [send]);
  const queueMove = useCallback((sessionKey: string, id: string, dir: -1 | 1) => { send({ t: 'queue-move', sessionKey, id, dir }); }, [send]);
  const queueClear = useCallback((sessionKey: string) => { send({ t: 'queue-clear', sessionKey }); }, [send]);
  const queueSetPaused = useCallback((v: boolean) => { send({ t: 'queue-set-paused', paused: v }); }, [send]);
  const queueRetarget = useCallback((sessionKey: string, model: string) => { send({ t: 'queue-retarget', sessionKey, model }); }, [send]);
  const queueRetry = useCallback((sessionKey: string, id: string) => { send({ t: 'queue-retry', sessionKey, id }); }, [send]);
  const queueRunBg = useCallback((sessionKey: string, id: string, model?: string) => { send({ t: 'queue-run-bg', sessionKey, id, model }); }, [send]);
  const queueRunNow = useCallback((sessionKey: string, id: string) => { send({ t: 'queue-run-now', sessionKey, id }); }, [send]);
  // O latch de pergunta pendente é gravado no servidor sob a chave com que o TURNO
  // começou (`new-xxx`), não sob a chave de display migrada — mesma tradução do
  // `stop`. Sem ela o clear caía numa chave que nunca existiu e a fila seguia presa.
  const queueForce = useCallback((sessionKey: string) => { send({ t: 'queue-force', sessionKey: serverKey.current[sessionKey] ?? sessionKey }); }, [send]);
  const resumeRun = useCallback((sessionKey: string) => {
    send({ t: 'resume-run', sessionKey: serverKey.current[sessionKey] ?? sessionKey });
    setResumeOffers((o) => clearOffer(o, sessionKey));
  }, [send]);

  // Chunks por lote de envio: fica sob os 60 frames/s do limitador global.
  const UPLOAD_BATCH = 40;
  const onUpload = useCallback((file: File) => {
    const key = activeRef.current;
    if (!key) return;
    // Mesmo arquivo chegando repetido (FileList duplicado do iOS, re-disparo de
    // paste/change, caminhos concorrentes) só sobe uma vez dentro da janela.
    if (!isFreshUpload(recentUploadSigs.current, fileSig(file), Date.now())) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      const mb = (n: number) => `${Math.round(n / 1_000_000)}MB`;
      updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: `⚠️ "${file.name}" tem ${mb(file.size)} — o limite de anexo é ${mb(MAX_UPLOAD_BYTES)}.` }], error: true, notice: true }]);
      return;
    }
    const clientId = newId('up');
    uploadOrigin.current.set(clientId, key);
    // Chip otimista na hora (com spinner) — antes só aparecia DEPOIS do ack do
    // servidor, sem feedback durante o upload. O 'uploaded' reconcilia pelo clientId.
    setAtts([...attachmentsRef.current, { name: file.name, path: clientId, clientId, uploading: true }]);
    void digestFile(file).then((hash) => {
      if (!hash) return;
      uploadHashes.current.set(clientId, hash);
      const cur = attachmentsRef.current;
      if (cur.some((a) => a.clientId === clientId)) setAtts(cur.map((a) => (a.clientId === clientId ? { ...a, hash } : a)));
    });
    let done = false;
    const fail = (msg: string) => {
      if (done) return; done = true;
      uploadOrigin.current.delete(clientId);
      // A late 'uploaded' ack (slow link past the 75s watchdog) must not bring the
      // chip back after the user was told it failed — same rule as removing it by hand.
      removedUploads.current.add(clientId);
      setAtts(attachmentsRef.current.filter((a) => a.clientId !== clientId));
      updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: msg }], error: true, notice: true }]);
    };
    // Watchdog: o chip NUNCA fica "carregando" pra sempre. Se no prazo (75s, mais
    // pra arquivo grande) ainda estiver uploading (sem ack, relay dropou), some + erro.
    setTimeout(() => {
      if (!done && attachmentsRef.current.some((a) => a.clientId === clientId && a.uploading)) {
        fail(`⚠️ Upload de "${file.name}" demorou demais — tente de novo.`);
      }
    }, uploadWatchdogMs(file.size));
    // Upload em CHUNKS via WS: fatia o base64 em pedaços pequenos (cada frame bem
    // abaixo do cap do relay), o backend remonta e sobe pro S3 server-side. Evita o
    // upload direto browser→edge fn (travava por CORS/Cloudflare) e o cap de frame.
    const reader = new FileReader();
    reader.onload = () => {
      // send() drops every chunk silently while the socket is closed; the chip then
      // spun for the full 75s watchdog. Fail now instead.
      if (wsRef.current?.readyState !== WebSocket.OPEN) {
        fail(`⚠️ Sem conexão com o servidor — "${file.name}" não foi enviado. Anexe de novo quando reconectar.`);
        return;
      }
      const res = String(reader.result);
      const b64 = res.includes(',') ? res.slice(res.indexOf(',') + 1) : res;
      const CHUNK = 700_000; // ~700KB de base64 por frame (folga sob o cap do relay)
      const total = Math.max(1, Math.ceil(b64.length / CHUNK));
      // Lotes espaçados: o limitador global do servidor (server/ws/guard.ts) aceita
      // rajada de 120 frames e 60/s; um .glb de 100MB são ~190 chunks e, numa rajada
      // só, o fim do arquivo era descartado e o chip girava até o watchdog.
      const sendBatch = (from: number) => {
        if (done || removedUploads.current.has(clientId)) return;
        if (wsRef.current?.readyState !== WebSocket.OPEN) {
          fail(`⚠️ Conexão caiu no meio do upload de "${file.name}" — anexe de novo.`);
          return;
        }
        const to = Math.min(total, from + UPLOAD_BATCH);
        for (let seq = from; seq < to; seq++) {
          send({ t: 'upload-chunk', uploadId: clientId, sessionKey: key, name: file.name, seq, total, dataB64: b64.slice(seq * CHUNK, (seq + 1) * CHUNK), clientId });
        }
        if (to < total) setTimeout(() => sendBatch(to), 1000);
      };
      sendBatch(0);
    };
    reader.onerror = reader.onabort = () => fail(`⚠️ Falha ao ler o arquivo "${file.name}" — tente anexar de novo.`);
    reader.readAsDataURL(file);
  }, [send, updateThread, setAtts]);

  const onRemoveAttachment = useCallback((path: string) => {
    for (const a of attachmentsRef.current) {
      if (a.path !== path || !a.clientId) continue;
      removedUploads.current.add(a.clientId);
      uploadOrigin.current.delete(a.clientId);
      uploadHashes.current.delete(a.clientId);
    }
    setAtts(attachmentsRef.current.filter((a) => a.path !== path));
  }, [setAtts]);

  // setPref (não savePref) nas prefs de conta: só ele avisa os assinantes, e é o
  // aviso que faz a sincronização empurrar a mudança pro Supabase.
  const changeMode = useCallback((m: PermMode) => { modeRef.current = m; setMode(m); setPref(MODE_KEY, m); }, []);
  const changeBypass = useCallback((b: boolean) => { bypassRef.current = b; setBypass(b); }, []);
  // Grava o override da sessão ATIVA (não vaza pra outras) e também atualiza o
  // default — só serve de semente pra sessões NOVAS, não reabre as já existentes.
  const changeModel = useCallback((m: string) => {
    defaultModelRef.current = m;
    setDefaultModel(m);
    setPref(MODEL_KEY, m);
    const key = activeRef.current;
    if (key) {
      modelBySessionRef.current = { ...modelBySessionRef.current, [key]: m };
      setModelBySession(modelBySessionRef.current);
    }
  }, []);
  const changeEffort = useCallback((e: Effort) => { effortRef.current = e; setEffort(e); setPref(EFFORT_KEY, e); }, []);
  const changeSelectedSkills = useCallback((ids: string[]) => { selectedSkillsRef.current = ids; setSelectedSkills(ids); savePref('selectedSkills', ids); }, []);
  const changeSelectedMcps = useCallback((ids: string[]) => { selectedMcpsRef.current = ids; setSelectedMcps(ids); savePref('selectedMcps', ids); }, []);

  // Busca por conteúdo: dispara no backend (grep) e guarda o termo p/ descartar
  // respostas atrasadas. <2 chars limpa os resultados.
  const onSearch = useCallback((q: string) => {
    searchQ.current = q;
    if (q.trim().length < 2) { setSearchResults([]); return; }
    send({ t: 'search', q });
  }, [send]);

  const onAttOpen = useCallback((path: string, name: string) => {
    setAttPreview({ path, name });
    send({ t: 'att-open', path });
  }, [send]);
  const onAttClose = useCallback(() => setAttPreview(null), []);
  const onAttThumb = useCallback((path: string) => {
    if (!shouldRequestThumb(attThumbsRef.current, thumbPending.current, thumbRequested.current, path)) return;
    thumbRequested.current.add(path);
    thumbPending.current.add(path);
    send({ t: 'att-open', path });
  }, [send]);
  // Sessão `new-` ainda não tem JSONL no servidor: não há o que destilar nem
  // arquivar, então o botão não dispara nada.
  const onHandoff = useCallback((sessionId: string) => {
    if (!sessionId || sessionId.startsWith('new-')) return;
    setHandoffBusy(true);
    // Teto acima do timeout da API no servidor (60s): se nem erro voltar, destrava.
    if (handoffTimer.current) clearTimeout(handoffTimer.current);
    handoffTimer.current = setTimeout(() => { handoffTimer.current = null; setHandoffBusy(false); }, 90_000);
    send({ t: 'session-handoff', sessionId });
  }, [send]);

  // Afunilar: uma destilação só sobre N sessões paradas, seguida do arquivamento
  // delas. Mesmo teto de tempo do handoff, mais folgado — o prompt é ~10x maior.
  const onFunnel = useCallback((sessionIds: string[]) => {
    const ids = sessionIds.filter((id) => id && !id.startsWith('new-'));
    if (!ids.length) return;
    setFunnelBusy(true);
    if (funnelTimer.current) clearTimeout(funnelTimer.current);
    funnelTimer.current = setTimeout(() => { funnelTimer.current = null; setFunnelBusy(false); }, 300_000);
    send({ t: 'sessions-funnel', sessionIds: ids });
  }, [send]);

  const onRefreshModels = useCallback(() => send({ t: 'refresh-models' }), [send]);
  const onClaudeLoginStart = useCallback(() => { setClaudeLogin({ state: 'waiting-url', optimistic: true }); send({ t: 'claude-login-start' }); }, [send]);
  const onClaudeLoginCode = useCallback((code: string) => send({ t: 'claude-login-code', code }), [send]);
  const onClaudeAccountGet = useCallback(() => send({ t: 'claude-account-get' }), [send]);
  const onClaudeLogout = useCallback(() => send({ t: 'claude-logout' }), [send]);
  const onClaudeLoginCancel = useCallback(() => { setClaudeLogin({ state: 'idle' }); send({ t: 'claude-login-cancel' }); }, [send]);
  // Abrir o painel de uso pede um número fresco na hora: o poll é de 5min e sem
  // isto abrir o popover mostrava o valor da última leitura sem dizer que era velho.
  const onRefreshPlanUsage = useCallback((force = false) => send(force ? { t: 'plan-usage-get', force: true } : { t: 'plan-usage-get' }), [send]);

  const onStop = useCallback((sessionKey?: string) => {
    // Guard: se um call-site fizer onClick={onStop}, o React passa o MouseEvent
    // como 1º arg — serializá-lo no send() estoura "circular structure" e o stop
    // nunca sai (o botão "não parava"). Só string é chave válida; o resto vira undefined.
    const raw = typeof sessionKey === 'string' ? sessionKey : undefined;
    const key = raw ?? activeRef.current;
    if (!key) return;
    // O servidor keyeia o thread pela chave com que o run começou ("new-xxx" numa
    // sessão nova) e nunca re-keyea. Mandar a chave de display migrada (sessionId real)
    // dava miss no `threads.get()` → kill no-op. Manda a chave real do servidor.
    // WS fechado: send() descarta calado e o turno segue vivo no servidor. Marcar
    // idle aqui era pior que não fazer nada — o latch `stopping` faz o reconnect
    // PULAR o 'busy'/'replay' da sessão, então o turno vivo ficava invisível.
    if (!send({ t: 'stop', sessionKey: serverKey.current[key] ?? key })) return;
    inFlight.current.delete(key);
    stopping.current.add(key);
    reconcileTools(key);
    delete runMsg.current[key];
    setPhases((p) => ({ ...p, [key]: 'idle' }));
  }, [send, reconcileTools]);

  // Editar mensagem do usuário: substitui no lugar e reenvia, em vez de enfileirar
  // uma nova bolha no fim. Reusa o MESMO msgId — o eco 'user' do servidor deduplica
  // por id, então a bolha não duplica. Turno em voo é parado antes (o servidor trata
  // "stop → send" como turno novo, não triagem), e as respostas à versão antiga,
  // que ficam obsoletas, são descartadas.
  const editUser = useCallback((msgId: string, text: string) => {
    const key = activeRef.current;
    const clean = text.trim();
    if (!key || !clean) return;
    // Mesmo guard do onSend: com WS fechado o send() descarta em silêncio — aqui
    // seria pior, o thread já teria sido TRUNCADO no slice abaixo. Nada muda;
    // o texto editado vai pro composer pra não se perder.
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      updateThread(key, (prev) => [...prev, { id: newId('e'), role: 'assistant', blocks: [{ type: 'text', md: '⚠️ Sem conexão com o servidor — a edição não foi aplicada. O texto editado foi pro composer.' }], error: true, notice: true }]);
      setDrafts((d) => ({ ...d, [key]: d[key] || clean }));
      return;
    }
    if (inFlight.current.has(key)) onStop(key);
    inFlight.current.add(key);
    stopping.current.delete(key);
    updateThread(key, (prev) => {
      const idx = prev.findIndex((m) => m.id === msgId && m.role === 'user');
      if (idx === -1) return prev;
      return [...prev.slice(0, idx), { ...prev[idx], text: clean, triage: undefined, ts: Date.now() }];
    });
    setSessions((prev) => prev.map((s) => (s.id === key ? { ...s, snippet: clean, relative: 'agora', mtime: Date.now(), waiting: false } : s)));
    // Same wire as a normal send: building it by hand here left out `effort`, so
    // every edit-and-resend ran at the account default (high) instead of the pick.
    send(buildSendWire(key, resumeId.current[key], clean, msgId));
  }, [send, updateThread, onStop, buildSendWire]);

  // Marca de maratona: o servidor é a fonte (ele é quem aplica os tetos), mas o
  // set local muda na hora pra o menu não piscar esperando o broadcast.
  const onToggleMarathon = useCallback((id: string, on: boolean) => {
    setMarathon((prev) => { const next = new Set(prev); on ? next.add(id) : next.delete(id); return next; });
    send({ t: 'set-marathon', sessionKey: id, on });
  }, []);

  const onRename = useCallback((id: string, title: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title } : s)));
    // Persiste no servidor (override em store.json) só p/ sessão real; `new-`
    // ainda não tem JSONL/UUID, fica só local até virar sessão de verdade.
    if (id && !id.startsWith('new-')) send({ t: 'set-meta', sessionId: id, title });
  }, []);

  // Descrição manual da sessão (ganha do resumo IA). Mesma regra do rename.
  const onDescribe = useCallback((id: string, summary: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, summary } : s)));
    if (id && !id.startsWith('new-')) send({ t: 'set-meta', sessionId: id, summary });
  }, []);

  // Fechar = arquivar. Sessão real -> backend esconde do list (não deleta JSONL);
  // sessão local `new-` (sem history) -> só remove da view. Some na hora; se era
  // a ativa, cai pra próxima (abrindo o history dela).
  // Remoção local do sidebar (some na hora, escolhe fallback ativo, limpa estado
  // por sessão). Compartilhada por arquivar e excluir — só muda a msg ao backend.
  const dropFromSidebar = useCallback((id: string, keepDraft = false) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeRef.current !== id) return next;
      const fb = next[0]?.id ?? '';
      focusSession(fb);
      if (fb && !fb.startsWith('new-') && !opened.current.has(fb) && send(reopenMsg(fb))) opened.current.add(fb);
      return next.map((s) => ({ ...s, active: s.id === fb }));
    });
    setThreads((prev) => { const n = { ...prev }; delete n[id]; return n; });
    setPhases((prev) => { const n = { ...prev }; delete n[id]; return n; });
    if (!keepDraft) setDrafts((prev) => { const n = { ...prev }; delete n[id]; return n; });
    setUsage((prev) => { const n = { ...prev }; delete n[id]; return n; });
    setTurnStats((prev) => { if (!(id in prev)) return prev; const n = { ...prev }; delete n[id]; return n; });
    setInterrupted((prev) => { if (!(id in prev)) return prev; const n = { ...prev }; delete n[id]; return n; });
    delete runMsg.current[id];
    delete resumeId.current[id];
    delete migratedTo.current[id];
    // ...e o ponteiro por VALOR (entrada keyed pelo `new-xxx` cujo alvo é este id).
    for (const ok in migratedTo.current) if (migratedTo.current[ok] === id) delete migratedTo.current[ok];
    setPendingSessionIds((prev) => {
      if (!(id in prev) && !Object.values(prev).includes(id)) return prev;
      const next = { ...prev };
      delete next[id];
      for (const ok in next) if (next[ok] === id) delete next[ok];
      return next;
    });
    delete runStartRef.current[id];
    delete lastActivity.current[id];
    opened.current.delete(id);
  }, [send, focusSession]);

  const onClose = useCallback((id: string) => {
    const real = !!id && !id.startsWith('new-');
    if (real) send({ t: 'hide', sessionId: id });
    // Archive is undoable: the unsent draft must still be there on Desfazer.
    dropFromSidebar(id, real);
  }, [send, dropFromSidebar]);

  // Excluir: some do cockpit por completo (nem em Arquivadas). O .jsonl no disco
  // permanece — exclusão é só do app.
  const onDelete = useCallback((id: string) => {
    if (id && !id.startsWith('new-')) send({ t: 'purge', sessionId: id });
    dropFromSidebar(id);
    // Só na exclusão: arquivar é reversível (onUnhide traz a sessão de volta) e o
    // composer dela tem que voltar com os anexos.
    clearPendingAtts(id);
  }, [send, dropFromSidebar]);

  // Desarquivar: backend reenvia sessions + archived; some da lista de arquivadas
  // na hora e reaparece no sidebar principal.
  const onUnhide = useCallback((id: string) => {
    setArchived((prev) => prev.filter((s) => s.id !== id));
    send({ t: 'unhide', sessionId: id });
  }, [send]);

  // Recarrega o histórico COMPLETO (em ordem de arquivo, inclui pré-compactação)
  // sobre o thread ativo. O 'open' normal só traz o caminho parentUuid ativo, então
  // mensagens antes de um /compact somem — este botão recupera tudo.
  const onOpenFull = useCallback((id: string) => {
    if (!id || id.startsWith('new-')) return;
    viewMode.current[id] = 'full';
    send({ t: 'open-full', sessionId: id });
  }, [send]);

  // Cada clique busca a página ANTERIOR à mensagem mais antiga na tela e prepende.
  // Repetível até o começo da sessão, sem teto — e cada frame tem tamanho fixo.
  const onLoadOlder = useCallback((id: string) => {
    if (!id || id.startsWith('new-')) return;
    viewMode.current[id] = 'full';
    send({ t: 'open-full', sessionId: id, before: threadsRef.current[id]?.[0]?.id });
  }, [send]);

  // Volta do histórico completo pro resumido (só o caminho ativo, capado em
  // historyLimit). É o inverso de onOpenFull — sem isto o botão "ver tudo" era
  // mão-única (carregava tudo e não dava pra recolher).
  // Reads a thread into memory without switching the active chat (Agent Base shows a waiting session's real question).
  const onLoadThread = useCallback((id: string) => {
    if (id && !id.startsWith('new-')) send({ t: 'open', sessionId: id });
  }, [send]);

  const onOpenSummary = useCallback((id: string) => {
    if (!id || id.startsWith('new-')) return;
    viewMode.current[id] = 'chain';
    send({ t: 'open', sessionId: id, chainOnly: true });
  }, [send]);

  const messages = threads[activeId] || [];
  const phase = phases[activeId] || 'idle';
  const settled = !!settledKeys[activeId];
  // Sessões com run vivo (pra dot pulsante no sidebar) — útil em run noturno
  // multi-sessão: ver de relance quem ainda trabalha sem abrir cada uma.
  // `phases` gets a new object on every streamed token, but the SET of
  // running keys usually doesn't change token to token. The canvas route
  // derives its whole layout from `running`, so a fresh Set identity per
  // token was re-filtering/re-laying-out/re-rendering ~300-600 nodes on
  // every delta frame from any agent. Keep the previous Set when membership
  // is unchanged so consumers that key off identity (useMemo/useEffect deps)
  // don't churn.
  const runningRef = useRef<Set<string>>(new Set());
  const running = useMemo(() => {
    const next = new Set(Object.keys(phases).filter((k) => phases[k] === 'thinking' || phases[k] === 'streaming'));
    const prev = runningRef.current;
    if (prev.size === next.size && [...next].every((k) => prev.has(k))) return prev;
    runningRef.current = next;
    return next;
  }, [phases]);
  // Display only: this process can't stream or stop those turns, so they stay
  // out of `running` (which drives phases, eviction and the stall watchdog).
  const runningAnywhere = useMemo(
    () => (liveElsewhere.length ? new Set([...running, ...liveElsewhere]) : running),
    [running, liveElsewhere],
  );
  // Canvas: a one-line composer inside a terminal window reaches a session that
  // may not even be the open chat tab, so it can't reuse onSend's
  // activeRef.current. ALWAYS the normal 'send' path (via buildSendWire, so
  // mcps/skills/bypass/effort/model match the composer exactly) — never
  // queue-add: that parked queue only drains in the agent process, with its
  // own pause/quota/cooldown, so a reply could sit unsent for hours. Server-
  // side, `send` already triages a busy session through routeSend (and
  // dispatch.ts resolves the live thread key by sessionId, so this is safe
  // even when the real run is keyed differently — canvas review #593). No
  // attachments, no optimistic bubble: the xterm transcript follower already
  // shows the live output.
  const dismissCanvasSendError = useCallback(() => setCanvasSendError(null), []);
  const onSendTo = useCallback((sessionId: string, text: string): boolean => {
    const clean = text.trim();
    if (!sessionId || !clean) return false;
    // Mirrors the server's own gate (CONFIG.maxPromptBytes, shared/limits.ts)
    // so an oversized canvas prompt never round-trips just to bounce off
    // routeSend's check — which, for a session rerouted onto a different live
    // thread key, fires before any 'triage' frame and can't always correlate
    // back to this window (canvas review #593 third pass item 4).
    if (new TextEncoder().encode(clean).length > MAX_PROMPT_BYTES) {
      toast('Prompt grande demais pra essa sessão — encurte e tente de novo.', { tone: 'error', durationMs: 6000 });
      return false;
    }
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      toast('Sem conexão com o servidor — a mensagem não foi enviada.', { tone: 'error', durationMs: 5000 });
      return false;
    }
    stopping.current.delete(sessionId); // parity with onSend: a new prompt cancels any stop latch
    const msgId = newId('u');
    pendingCanvasSend.current.set(sessionId, { msgId, text: clean, sessionId });
    pendingCanvasMsgId.current.set(msgId, sessionId); // p/ o 'triage' aliasar se rotear pra outra chave
    setTimeout(() => {
      if (pendingCanvasSend.current.get(sessionId)?.msgId === msgId) pendingCanvasSend.current.delete(sessionId);
      pendingCanvasMsgId.current.delete(msgId);
    }, CANVAS_SEND_PENDING_MS);

    send(buildSendWire(sessionId, resumeId.current[sessionId] ?? sessionId, clean, msgId));
    return true;
  }, [send, buildSendWire]);
  // Card do canvas em modo "fork" (session-reuse.ts): dispara um chat paralelo
  // que herda o transcript inteiro de `parentSessionId` (--fork-session, server/
  // engine/claude.ts) sem tocar o turno do pai. Mesma resolução de bypass/
  // skills/mcps/effort/model do composer (buildForkWire espelha buildSendWire)
  // — só o wire shape muda (sem sessionKey/msgId: o servidor cria a sessão).
  // O forkId real volta via 'canvas-card-fork-ok' (ver onServer acima).
  const onLaunchFork = useCallback((parentSessionId: string, cardId: string, text: string): boolean => {
    const clean = text.trim();
    if (!parentSessionId || !clean) return false;
    if (new TextEncoder().encode(clean).length > MAX_PROMPT_BYTES) {
      toast('Prompt grande demais pra forkar essa sessão — encurte e tente de novo.', { tone: 'error', durationMs: 6000 });
      return false;
    }
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      toast('Sem conexão com o servidor — o fork não foi disparado.', { tone: 'error', durationMs: 5000 });
      return false;
    }
    send(buildForkWire(
      {
        canBypass: !!capsRef.current?.canBypass, bypassOn: bypassRef.current,
        selectedSkills: selectedSkillsRef.current, selectedMcps: selectedMcpsRef.current,
        mode: modeRef.current, effort: effortRef.current,
      },
      parentSessionId, cardId, clean, pinSessionModel(parentSessionId),
    ));
    return true;
  }, [send, pinSessionModel]);
  // Marca o início do turno por sessão (idle→running) e limpa no fim, pra o card
  // do sidebar mostrar há quanto tempo aquela sessão trabalha.
  useEffect(() => {
    const cur = runStartRef.current;
    let changed = false;
    for (const k of running) if (cur[k] === undefined) { cur[k] = Date.now(); changed = true; }
    for (const k of Object.keys(cur)) if (!running.has(k)) { delete cur[k]; changed = true; }
    if (changed) setRunStart({ ...cur });
  }, [running]);
  // LRU de threads: numa aba aberta por semanas (daily driver), cada sessão
  // visitada deixa o Message[] inteiro em memória pra sempre. Acima do teto,
  // despeja as mais antigas por atividade — nunca a ativa, nem com run vivo, nem
  // locais `new-`. Reabrir re-busca o history do JSONL (tira do `opened`).
  const THREAD_CAP = 30;
  useEffect(() => {
    const drop = selectEvictions(Object.keys(threadsRef.current), {
      active: activeRef.current,
      cap: THREAD_CAP,
      running,
      inFlight: inFlight.current,
      lastActivity: lastActivity.current,
    });
    if (!drop.length) return;
    for (const k of drop) opened.current.delete(k);
    const prune = <T,>(m: Record<string, T>): Record<string, T> => {
      const n = { ...m };
      for (const k of drop) delete n[k];
      return n;
    };
    setThreads(prune);
    setPhases((p) => (drop.some((k) => k in p) ? prune(p) : p));
    setUsage((u) => (drop.some((k) => k in u) ? prune(u) : u));
    setTurnStats((t) => (drop.some((k) => k in t) ? prune(t) : t));
    setInterrupted((p) => (drop.some((k) => k in p) ? prune(p) : p));
    pruneRefs([
      lastActivity.current, resumeId.current, runMsg.current, runStartRef.current,
      usageRef.current, turnBaseRef.current, liveCharsRef.current, liveRealRef.current,
      serverKey.current, viewMode.current,
    ], drop);
    // migratedTo é keyed pelo `new-xxx` (valor = id real); despejar o id real
    // tem que limpar o ponteiro por VALOR, senão o mapa cresce sem teto numa aba
    // de dias e um frame tardio `new-xxx` ressuscitaria a sessão já despejada.
    for (const ok in migratedTo.current) if (drop.includes(migratedTo.current[ok])) delete migratedTo.current[ok];
    setPendingSessionIds((prev) => {
      const stale = Object.keys(prev).filter((ok) => drop.includes(prev[ok]));
      if (!stale.length) return prev;
      const next = { ...prev };
      for (const ok of stale) delete next[ok];
      return next;
    });
  }, [activeId, running]);

  // Watchdog: enquanto algo roda, tica a cada 5s pra recomputar "quietas". O dot
  // só APARECE via este tick (sessão parada não muda phases→running, então o memo
  // não recomputa sozinho); 20s deixava o sinal até 20s atrasado. 5s aperta isso
  // sem custo — só re-renderiza enquanto há run vivo.
  useEffect(() => {
    if (running.size === 0) return;
    const id = setInterval(() => setClockTick((n) => n + 1), 5_000);
    return () => clearInterval(id);
  }, [running.size]);
  // Sessão viva mas sem nenhum frame há >2min = "quieta" (tool longo, rate-limit
  // ou travada). Não é alarme — só um sinal de relance pra olhar a madrugada.
  const stalled = useMemo(() => {
    void clockTick;
    return computeStalled(running, lastActivity.current, Date.now());
  }, [running, clockTick]);
  // A sessão aberta está sempre "vista": ao abri-la (ou quando seu mtime avança
  // com ela em foco) grava o mtime atual, limpando o badge de atualizada.
  useEffect(() => {
    if (!activeId) return;
    const s = sessions.find((x) => x.id === activeId);
    if (!s) return;
    setSeen((prev) => {
      if (prev[activeId] === s.mtime) return prev;
      const next = { ...prev, [activeId]: s.mtime };
      saveSeen(seenBox, next);
      return next;
    });
  }, [activeId, sessions]);
  // Sessão não-ativa cujo mtime avançou além do visto = produziu output novo.
  const updated = useMemo(
    () => computeUpdated(sessions, seen, activeId, running),
    [sessions, seen, activeId, running]
  );
  const draft = drafts[activeId] || '';
  const unsent = { drafts, attachments: attachments.length };
  // Modelo efetivo da sessão ativa: override próprio, senão o do último turno
  // dela, senão o default (semente) — o seletor nunca mostra um modelo que o
  // próximo envio não usaria.
  const model = resolveSessionModel(modelBySession[activeId], messages, defaultModel);
  const contextTokens = usage[activeId] || 0;
  const contextModel = usageModel[activeId] ?? null;
  // Recalculado a cada render: o cache esfria com o RELÓGIO, não com um evento —
  // sem re-render o aviso não apareceria numa aba parada, que é exatamente o
  // cenário de 04/09 (sessões ociosas há horas recebendo prompt).
  // Fallback pro `mtime` da sessão (mtime do JSONL = última atividade real): num
  // F5 o mapa de lastUsageAt nasce vazio, e sem isto TODA sessão aparecia como
  // cache frio logo após recarregar a página. Aviso que grita à toa é aviso que se
  // aprende a ignorar — e este existe justamente pra ser levado a sério.
  const lastAt = lastUsageAt[activeId] ?? sessions.find((s) => s.id === activeId)?.mtime;
  const sendCost = composerCost({ ctxTokens: contextTokens, lastUsageAt: lastAt, planUsage, now: Date.now() });
  const liveTurnTokens = liveTurn[activeId] || 0;
  const turnStartedAt = runStart[activeId];
  const activeBgAgents = bgAgents[activeId] ?? EMPTY_AGENTS;
  const lastTurn = turnStats[activeId];
  const lastEnd = interrupted[activeId];
  const setDraft = useCallback((v: string) => setDrafts((d) => ({ ...d, [activeRef.current]: v })), []);

  // Drafts não-enviados sobrevivem a reload. Só persiste sessões reais (uuid) e
  // não-vazias — keys `new-xxx` são efêmeras e não casam após reload.
  // Debounced: every keystroke re-serialized every draft (a quoted document can be
  // hundreds of KB) into localStorage. pagehide and unmount flush the last one.
  // Only a tab whose drafts changed writes: an idle tab closing after another
  // tab saved would otherwise overwrite that tab's drafts with its old snapshot.
  // Mobile may kill a backgrounded tab without pagehide, so hiding flushes too.
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const draftsSaved = useRef(drafts);
  const saveDrafts = useCallback(() => {
    if (draftsRef.current === draftsSaved.current) return;
    draftsSaved.current = draftsRef.current;
    savePref('drafts', persistableDrafts(draftsRef.current));
  }, []);
  useEffect(() => {
    const t = setTimeout(saveDrafts, DRAFTS_SAVE_MS);
    return () => clearTimeout(t);
  }, [drafts, saveDrafts]);
  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') saveDrafts(); };
    window.addEventListener('pagehide', saveDrafts);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', saveDrafts);
      document.removeEventListener('visibilitychange', onHidden);
      saveDrafts();
    };
  }, [saveDrafts]);

  // Override de modelo por sessão — mesma regra dos drafts: sessões `new-xxx` são
  // efêmeras e não casam depois de um reload.
  // Also drops sessions that no longer exist (deleted, or gone from both lists):
  // the map was never pruned and grew in localStorage for good. Only once the
  // list has loaded, or a cold start would wipe every override.
  useEffect(() => {
    const known = loading ? null : new Set([...sessions.map((s) => s.id), ...archived.map((s) => s.id)]);
    savePref('modelBySession', persistableModelOverrides(modelBySession, known));
  }, [modelBySession, sessions, archived, loading]);

  const attachmentsView = useMemo(() => markDuplicates(attachments, sentHashes[activeId]), [attachments, sentHashes, activeId]);

  return { blockers: blockersApi.api, held: heldApi.api, ...dropsApi, ...vaultApi, ...cronsApi, ...teamApi, ...botFilesApi, deliverables: deliverablesApi.api, deployWait: deployWaitApi.deployWait, onDeployWaitGet: deployWaitApi.onDeployWaitGet, ...agentHistoryApi, sessionFileData: sessionFilesApi.sessionFileData, onSessionFileGet: sessionFilesApi.onSessionFileGet, botComputers: botComputerApi.botComputers, onBotComputerGet: botComputerApi.onBotComputerGet, ...teamWallApi.api, ...villagePanelApi.api, ...villageRoundApi.api, grokUsage: grokUsageApi.grokUsage, onRefreshGrokUsage: grokUsageApi.onRefreshGrokUsage, ...pointsApi, ...contextsApi, ...memoriesApi, ...skillsApi, ...graphsApi, ...canvasApi, planner: plannerApi, ...adminApi, incidents: incidentsApi.incidents, onIncidentsGet: incidentsApi.onIncidentsGet, mcps: mcpsApi.mcps, mcpsBusy: mcpsApi.mcpsBusy, onMcpsGet: mcpsApi.onMcpsGet, agents: agentsApi.agents, claudeImport: claudeImportApi, connections: connectionsApi.connections, connectionsLoaded: connectionsApi.loaded, onConnectionsGet: connectionsApi.refresh, probeResult: probeApi.probeResult, probeBusy: probeApi.probeBusy, onProviderProbe: probeApi.onProviderProbe, onProviderProbeReset: probeApi.onProviderProbeReset, sessions, loading, activeId, setActiveId, messages, threads, onLoadThread, phase, settled, terminalBusy: terminalBusyId === activeId, sessionTodos: sessionTodos[activeId], allSessionTodos: sessionTodos, allBgAgents: bgAgents, running, runningAnywhere, stalled, updated, seen, runStart, draft, setDraft, unsent, conn, reconnectNow, authRequired, agentOnline, submitToken, rate, planUsage, planBlockedUntil, planReadAt, planNextReadAt, stats, capacity, archived, contextTokens, contextModel, usageModel, sendCost, liveTurnTokens, turnStartedAt, bgAgents: activeBgAgents, usage, truncated: !!truncated[activeId], lastTurn, lastEnd, interrupted, searchResults, onSearch, marathon, onToggleMarathon, attachments: attachmentsView, onUpload, onRemoveAttachment, attPreview, onAttOpen, onAttClose, attThumbs, onAttThumb, mode, setMode: changeMode, caps, claudeReady, claudeLogin, claudeAccount, onClaudeAccountGet, onClaudeLogout, onClaudeLoginStart, onClaudeLoginCode, onClaudeLoginCancel, bypass, setBypass: changeBypass, model, setModel: changeModel, models, onRefreshModels, onRefreshPlanUsage, effort, setEffort: changeEffort, selectedSkills, setSelectedSkills: changeSelectedSkills, mcpServers, selectedMcps, setSelectedMcps: changeSelectedMcps, slashCommands, term, discoveredTerms, listTerms, onSend, onSendTo, canvasSendError, dismissCanvasSendError, onLaunchFork, canvasForkRuns, pendingSessionIds, onApproveWorkflow, onEditUser: editUser, onStop, onNew, onNewWithDraft, onHandoff, onLaunchAgent, handoffBusy, onFunnel, funnelBusy, onRename, onDescribe, onClose, onDelete, onUnhide, onOpenFull, onLoadOlder, onOpenSummary, queue, queueAdd, queueRemove, queueEdit, queueMove, queueClear, queuePaused, queueReleaseAt, queueSetPaused, queueRetry, queueRetarget, queueRunBg, queueRunNow, queueForce, resumeOffer: resumeOffers[activeId] ?? null, resumeRun, onOpenBot };
}
