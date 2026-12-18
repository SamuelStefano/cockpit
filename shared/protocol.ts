// Tipos compartilhados entre backend (server/) e frontend (src/).
// REGRA (squad L3): types-only — zero import de node:*/fs. O bundle do browser
// importa este arquivo.

import type { Blocker } from './blockers';
import type { BoxPowerAction, BoxPowerResult } from './box-power';
import type { AreaBudget, AreaId, CanvasBoard, CanvasCard, CanvasFlow, CanvasFlowRun, CanvasGraph, CanvasPos, CardPlain, CardStatus, OrchestratorActivity, OrchestratorInfo, SessionPeek, TermStats } from './canvas';
import type { DepartmentId } from './departments';
import type { AreaUsage } from './canvas-budget';
import type { PlannerPrStates } from './planner-prs';
import type { PlannerMove, PlannerTask, TaskHandoff } from './planner';
import type { DflDraft, DraftOp } from './dfl-drafts';
import type { McpsState } from './mcps';
import type { Connection } from './connections';
import type { ProbeResult } from './provider-probe';
import type { ClaudeImportResult, ClaudeImportScan, ImportKind } from './claude-import';
import type { ByoKeyView } from './byo-providers';
import type { AgentView, AgentPreset, AgentStatus, AgentCustomField } from './agents';
import type { TeamMessage, HeldTeamMessage } from './team-messages';
import type { TeamMeeting } from './team-meeting';
import type { ExecutorState, HeavyJob } from './heavy-job';
import type { TeamState } from './team-state';
import type { TeamWall } from './team-wall';
import type { PanelAlert, VillagePanel } from './village-panel';
import type { TalkChunkPayload, TalkPayload } from './team-talk';
import type { WatchChunk, WatchItem, WatchState } from './team-watch';
import type { PrDetail, PrDiff, PrsSnapshot, SessionPrs } from './prs';
import type { BoxHealth, SmokeResult } from './box-health';
import type { VersionKind, VersionMeta } from './versions';
import type { VillagePlanView, VillageView } from './village';

export interface ToolDiff {
  path: string;
  old: string;
  new: string;
}

// AskUserQuestion: o modelo pergunta com opções. Como o engine roda `claude -p`
// single-shot (stdin ignorado), NÃO dá pra responder no meio do turno — a UI
// renderiza as opções e a escolha vira o PRÓXIMO prompt (resume). Espelha o
// schema do tool: cada pergunta tem header curto, texto e 2-4 opções.
export interface ToolQuestionOption { label: string; description?: string }
export interface ToolQuestion {
  question: string;
  header: string;
  multiSelect: boolean;
  options: ToolQuestionOption[];
  image?: string; // proposal picture: a path in the bot's workspace or an https URL
  deadline?: string; // free text shown in the footer ("10:30"): when the bot holds the round
}

// MCP Apps (SEP-1865): uma tool MCP pode declarar `_meta.ui.resourceUri` apontando
// pra um recurso `ui://` com HTML. O `claude -p` ACHATA esse bloco em texto antes de
// chegar aqui (spike F0: `[Resource from srv at ui://…] <html>`), então o Deck lê o
// recurso direto do server MCP, por fora do stream.
export interface McpAppView {
  uri: string;
  html: string;
  csp?: { connectDomains?: string[]; resourceDomains?: string[]; frameDomains?: string[] };
}

export interface ToolCall {
  id: string; // = tool_use_id (correlação running -> done; squad H1)
  name: string;
  label: string;
  command: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
  exit?: number;
  expanded?: boolean;
  diff?: ToolDiff; // Edit/Write: antes/depois p/ render de diff colorido
  markdown?: string; // corpo rico (ex: plano do ExitPlanMode) renderizado como md
  questions?: ToolQuestion[]; // AskUserQuestion: perguntas com opções clicáveis
  todos?: ToolTodo[]; // TodoWrite: lista de tarefas (pending/in_progress/completed)
  workflow?: ToolWorkflow;
  app?: McpAppView; // MCP App: HTML sandboxed renderizado no lugar do card cru
  appInput?: Record<string, unknown>; // argumentos da tool, entregues ao iframe
  output: string[];
}

export interface ToolWorkflow {
  name?: string;
  description?: string;
  script?: string;
  scriptPath?: string;
}

export interface ToolTodo {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
  activeForm?: string; // forma gerúndio mostrada enquanto in_progress ("Rodando testes")
}

export interface TextBlock {
  type: 'text';
  md: string;
}

export interface CodeBlock {
  type: 'code';
  lang: string;
  code: string;
}

export interface ToolBlock {
  type: 'tool';
  tool: ToolCall;
}

// Raciocínio estendido (extended thinking). Só aparece quando o modelo pensa;
// renderizado colapsado por padrão (ruído alto, valor pra debug/transparência).
export interface ThinkingBlock {
  type: 'thinking';
  text: string;
  expanded?: boolean;
}

export type Block = TextBlock | CodeBlock | ToolBlock | ThinkingBlock;

// Veredito do triador (squad de triagem): roteia um prompt enviado com o turno
// atual ocupado. wait=enfileira; answer=subagente responde em bolha à parte;
// priority=interrompe o turno atual; merge=roda em seguida como complemento.
export type TriageAction = 'wait' | 'answer' | 'priority' | 'merge';
export interface TriageVerdict { action: TriageAction; reason: string }

export interface UserMessage {
  id: string;
  role: 'user';
  text: string;
  ts?: number; // epoch ms; ausente em sessões antigas sem timestamp no JSONL
  triage?: TriageVerdict; // anexado quando a msg foi triada (enviada com turno ocupado)
}

export interface AssistantMessage {
  id: string;
  role: 'assistant';
  blocks: Block[];
  ts?: number; // epoch ms; ausente em sessões antigas sem timestamp no JSONL
  error?: boolean; // bubble de erro do turno (habilita "tentar novamente" na UI)
  // Error bubble that is NOT a failed turn (offline, refused, queue): the prompt
  // it refers to is not the last user bubble, so it must not arm "tentar novamente".
  notice?: boolean;
  quick?: boolean; // resposta-rápida de subagente (triagem 'answer'); fora do turno principal
  model?: string; // modelo EFETIVO daquele turno; rotula a bolha (evita anacronismo ao trocar modelo mid-thread)
  stats?: TurnBubbleStats; // gasto/tempo/tokens do turno, carimbado no 'done' pra exibição discreta sob a bolha
}

// Métricas do turno carimbadas na bolha do assistant (ground-truth do result do
// CLI). tokens = total faturável do turno (input+output+cache); o usage ao vivo
// mostra só o FILL da janela, não o que o prompt gastou.
export interface TurnBubbleStats { costUsd?: number; durationMs?: number; tokens?: number; inputTokens?: number; outputTokens?: number }

// Marca inline na thread onde o CLI auto-compactou o contexto (DR-012). Não é
// turno: é um divisor que explica o salto no medidor e que o pré-compactação está
// em "ver tudo". preTokens = tamanho da janela antes do corte.
export interface PrLink { label: string; url: string }

export interface CompactMessage {
  id: string;
  role: 'compact';
  trigger?: string; // 'auto' | 'manual' (/compact)
  preTokens?: number;
  // Marcadores finos reusam o divisor: 'wakeup' (loop agendado acordou),
  // 'pr' (pull request aberto — label + url clicável) e 'bg-task' (background
  // task terminou e o turno retomou sozinho). Sem kind = compactação.
  kind?: 'wakeup' | 'pr' | 'bg-task';
  label?: string;
  url?: string;
  ts?: number;
  // Nº de marcadores consecutivos coalescidos num divisor só (loop noturno gera
  // dezenas de wakeups seguidos — empilhados viravam poluição visual).
  count?: number;
  // Run de marcadores 'pr' coalescidos: cada link segue clicável, mas num divisor
  // só. Um lote de PRs em sequência enchia a tela e escondia prompt e resposta.
  prs?: PrLink[];
}

export type Message = UserMessage | AssistantMessage | CompactMessage;

// Por que o turno morto não foi retomado sozinho. 'external-kill' = sinal externo
// (deploy, earlyoom, pkill) que ainda estava acontecendo; 'ctx-hard' = sessão
// grande demais; 'exhausted' = a retomada automática já falhou; 'quota' = sem
// janela de token pra o turno novo sobreviver.
export type ResumeOfferReason = 'external-kill' | 'ctx-hard' | 'exhausted' | 'quota';

export interface DeployWaitTurn { sessionId?: string; queued?: boolean }
export interface DeployWait {
  commit: string;
  subject: string;
  since?: number; // ms; absent when the watcher has not started the clock
  turns: DeployWaitTurn[];
  checkFailed?: boolean;
}

export interface SessionMeta {
  id: string;
  title: string;
  relative: string;
  snippet: string;
  summary?: string; // resumo IA do que a sessão fez (gerado ao fim do turno)
  mtime: number;
  count: number;
  // Turno parou num AskUserQuestion pendente (sem tool_result nem prompt humano
  // depois) — agrupa a sessão em "Aguardando você". Só o card conta: qualquer
  // fecho em "?" marcava sessões ociosas e afogava a fila acionável.
  waiting?: boolean;
  // O ÚLTIMO turno fechado terminou limpo (server/ws/runs.ts isCleanTurnClose),
  // persistido por server/sessions/turn-outcome.ts. undefined = nunca fechou
  // um turno neste processo (sessão antiga, ou servidor reiniciado depois do
  // último fecho) — tratado como "não sabemos", nunca como crash.
  lastTurnOk?: boolean;
}

// Memória do agente surfaceada read-only na aba Contextos.
export interface ContextMeta {
  id: string;
  title: string;
  description: string;
  type: string; // user | feedback | project | reference | memory
  mtime: number;
}

// Memória da equipe: o que os agentes ligados a ela sabem antes da conversa
// começar. `agents` = ids dos bots que a leem. Ligada a ninguém = só consulta.
export interface Memory {
  id: string;
  title: string;
  body: string;
  agents: string[];
  updatedAt: number;
  updatedBy: string;
  fileName?: string;
  fromDisk?: boolean;
}
export type MemoryInput = Pick<Memory, 'title' | 'body' | 'agents'> & { id?: string; fileName?: string };

// Skill do agente (dir com SKILL.md) surfaceada read-only na rota Skills.
export type SkillRisk = 'read' | 'write' | 'net';
export interface SkillMeta {
  id: string;
  name: string;
  description: string;
  mtime: number;
  // Frontmatter `source:`; absent on the wire = a skill of the Deck itself. Any
  // other value is the name of the host MCP that ships it.
  source?: string;
  // Frontmatter `risk:`; absent = the UI shows `read`.
  risk?: SkillRisk[];
  // Ids of the team bots that can run it (a bot without a skill list runs all).
  usedBy?: string[];
}

// DFL Skills registry (skills.devfellowship.com), read server-side with the
// owner's DFL session. Packs are a root skill plus the skills it routes to.
export type PackRole = 'root' | 'required' | 'optional' | 'suggested';

export interface RegistrySkill {
  source: string;
  slug: string;
  name: string;
  description: string;
  author: string | null;
  tags: string[];
  categories: string[];
  visibility: string;
}

export interface RegistryPackMember {
  source: string;
  slug: string;
  role: PackRole;
  published: boolean;
}

export interface RegistryPack {
  source: string;
  slug: string;
  name: string;
  description: string;
  root: string;
  members: RegistryPackMember[];
}

export interface RegistryCatalog {
  skills: RegistrySkill[];
  packs: RegistryPack[];
  // The API answered with the public tier only: no DFL session on this box (or the
  // token was not sent), so internal skills are hidden, not missing.
  publicOnly?: boolean;
  fetchedAt: number;
}

export interface RegistryRef { source: string; slug: string }

// Referência de um drop privado (server/drop.ts). É o ÚNICO retorno do drop-put:
// prova que o arquivo existe e casa (sha256), sem carregar o conteúdo — que não
// pode entrar no estado do cliente nem no transcript.
export interface DropRef {
  slug: string;
  path: string;
  bytes: number;
  sha256: string;
  mtime: number;
  expiresAt?: number;
}

// Metadata of a box-vault secret (server/vault.ts). Never carries the value.
export interface VaultItem {
  name: string;
  bytes: number;
  agents: string[];
  createdAt: number;
  updatedAt: number;
}

// Uso/tokens por sessão (time-series agregada do SQLite) — observatório.
export interface SessionUsage {
  sessionId: string;
  ctxTokens: number;      // último contexto observado (fill da janela)
  outputTokens: number;   // soma de saída (proxy de geração/custo)
  samples: number;
  lastTs: number;
  model: string | null;        // id EFETIVO devolvido pela API (nunca carrega a variante)
  requestedModel: string | null; // id PEDIDO no seletor — só ele diz se a sessão roda `[1m]`

  costUsd: number;        // custo estimado (preço público aproximado por modelo)
}

export interface DailyUsage {
  day: number;            // epoch ms do início do dia local
  output: number;         // tokens de saída no dia
  cost: number;           // custo estimado no dia (USD)
}

export interface UsageStats {
  sessions: SessionUsage[];
  totalOutput: number;
  totalSamples: number;
  totalCost: number;      // soma do custo estimado de todas as sessões
  series: DailyUsage[];   // buckets diários (últimos N dias) pra trend
}

// Uso do PLANO (claude.ai/settings/usage) — quota global da conta, NÃO contexto
// de chat. utilization = % já consumida da janela. O backend lê isto do endpoint
// OAuth; só os números chegam ao cliente — o token nunca sai do servidor.
// Uma linha do painel de uso. A Anthropic devolve `limits[]` com um item por teto
// ativo na conta — inclui tetos ESCOPADOS por modelo (ex.: "Fable"), que não têm
// campo próprio no corpo da resposta e só existem dentro dessa lista.
export interface PlanLimit {
  id: string;
  label: string;
  pct: number;              // 0..100
  resetsAt: number | null;  // epoch ms
  severity: 'normal' | 'warning' | 'critical';
  scoped: boolean;          // teto de um modelo específico, não da conta inteira
}

export interface PlanUsage {
  fiveHour: number;         // 0..100 — % consumida da janela de 5h (a que o usuário vê)
  sevenDay: number;         // 0..100 — % consumida da janela de 7 dias
  resetsAt: number | null;  // epoch ms do reset da janela de 5h
  sevenDayResetsAt: number | null;
  limits: PlanLimit[];
}

// Harness de orquestração próprio (motor separado da CLI, ver .sdd/cockpit/agent-harness).
// Motor V1 = plain @anthropic-ai/sdk (DR-004). Seleção de modelo é SEMPRE explícita
// (DR-003): 4 modos, e mesmo 'auto' é uma escolha por-task do usuário, nunca herança global.
export type HarnessContext = 'pentest' | null;
export type HarnessTier = 'simple' | 'medium' | 'complex';
export type HarnessMode = 'auto' | 'model' | 'orchestrated';

// via: 'plan' roda pelo CLI `claude` no OAuth do plano (zero custo em dólar, cota do
// plano); 'api' roda pela API pay-as-you-go (custo em centavos, contexto enxuto).
export type HarnessVia = 'plan' | 'api';

// auto: classificador sugere um modelo nativo por complexidade.
// model: modelo nativo Anthropic específico, escolhido na mão.
// orchestrated: executor barato + advisor forte (Opus/Fable) supervisionando (advisor tool).
export type HarnessModelChoice =
  | { mode: 'auto'; via: HarnessVia }
  | { mode: 'model'; model: string; via: HarnessVia }
  | { mode: 'orchestrated'; executor: string; advisor: string };

export interface HarnessNativeModel { id: string; label: string; tier: HarnessTier }
// Catálogo que alimenta o seletor da UI (tudo selecionável — pedido do Samuel).
export interface HarnessConfig {
  nativeModels: HarnessNativeModel[];
  hasApiKey: boolean; // ANTHROPIC_API_KEY no env gerenciado — sem ela o modo nativo não roda
}

export interface HarnessTaskView {
  id: string;
  ts: number;
  prompt: string;
  context: HarnessContext;
  mode: HarnessMode;
  via?: HarnessVia;      // 'plan' rodou no plano (custo 0), 'api' pay-as-you-go
  tier: HarnessTier;
  tierReason: string;
  model: string;         // modelo/label efetivo mostrado ao usuário
  status: 'running' | 'done' | 'error';
  resultText?: string;
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
  durationMs?: number;
  error?: string;
}

export interface HarnessEvent {
  kind: 'classified' | 'model-selected' | 'text' | 'done' | 'error';
  tier?: HarnessTier;
  reason?: string;
  model?: string;
  text?: string;
  costUsd?: number;
  message?: string;
}

// Fila ESTACIONADA (overnight/quota-out): prompt que o usuário enfileirou pra
// rodar "quando der" — o drainer no servidor dispara sozinho quando a sessão fica
// ociosa E a quota volta, sem depender do browser aberto. Projeção enviada ao
// cliente: só o necessário pra a UI listar/gerenciar (params server-only não vazam).
// `held` = o item subiu, o turno morreu sem consumi-lo e ele bateu o teto de
// tentativas: fica guardado mas para de ser redisparado até o usuário mandar retomar.
// `model` é o único param de execução que a UI expõe: o disparo em background
// deixa trocá-lo, e sem ele o seletor não teria como partir do valor enfileirado.
export interface ParkedView { sessionKey: string; id: string; text: string; at: number; held?: boolean; model?: string }

// --- WebSocket protocol ----------------------------------------------------

// Modo de permissão exposto na UI. 'plan' = só planeja (nada executa);
// 'auto' = roda o ciclo sozinho (allow-list COM Bash, permission-mode default);
// 'acceptEdits' = agente edita E roda comandos. 'bypassPermissions' NÃO é um
// PermMode: é um flag separado (`bypass` no send) atrás do gate admin+env+loopback
// (#94, DR-011), pra o safeMode continuar rejeitando bypass vindo como mode.
export type PermMode = 'plan' | 'auto' | 'acceptEdits';
// Nível de pensamento (--effort do CLI). Default do Deck = 'low' (econômico).
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

// Cron do Deck: dispara um prompt em horário agendado (turno autônomo). Schedule
// minimalista: intervalo (a cada N min), diário (minuto do dia, hora local) ou uma
// vez só (`atMs`, timestamp absoluto — dispara e se auto-pausa).
export interface CronSchedule { kind: 'interval' | 'daily' | 'once'; everyMinutes?: number; atMinute?: number; atMs?: number }
export interface Cron {
  id: string;
  name: string;
  prompt: string;
  schedule: CronSchedule;
  model?: string;
  mode?: PermMode;
  effort?: Effort;
  enabled: boolean;
  lastRun?: number;
  createdAt: number;
  // Rotina de um bot da Equipe: dispara na thread do bot (`bot-<id>`), com a identidade dele.
  botId?: string;
  // 'recado': `prompt` is delivered as a message to `botId`'s conversation; nothing else runs.
  kind?: 'recado';
}
// Bot da Equipe: um agente persistente com nome, cargo e mascote, dono de UMA thread
// contínua (sessionId). Persistido em ~/.cockpit/team.json (server/team.ts).
// A hierarquia (parentId) é convenção de prompt, não do sistema. `profile`
// 'restricted' é o gancho da fatia E (tools/MCP mínimos); hoje só é gravado.
export type MascotShape = 'drop' | 'blob' | 'tri' | 'bean';
export interface TeamMascot { shape: MascotShape; color: string }
export type TeamProfile = 'full' | 'restricted';
export interface BotPermissions { read: boolean; write: boolean; net: boolean }
export interface RosterBox {
  label: string;
  online: boolean;
  self: boolean;
}

export interface WsCommit { hash: string; message: string; at: number; source: 'deck' | 'github' }
// `tooBig`: the bodies were left out of the frame; restore still works server-side.
export interface WsDiffFile { path: string; old: string; new: string; tooBig?: boolean }
export interface WsConflict { botId: string; path: string }
// `repo` absent = local history only ("Só local").
export interface WsRepoStatus { repo?: string; head?: string; at?: number; pending?: boolean }

export interface TeamBot {
  id: string;
  name: string;
  label: string;
  instructions: string;
  mascot: TeamMascot;
  parentId?: string;
  department?: DepartmentId;
  // Project house the bot works in on the team world (a project id, e.g. 'itera').
  project?: string;
  // Building the bot lives in on the team world (a building id, e.g. 'deck').
  home?: string;
  // Desk index inside that building (0..63); the world uses it when the desk is free.
  homeSeat?: number;
  sprite?: string;
  primary?: boolean;
  sessionId?: string;
  // Sessions this bot left behind on `team rotate` (newest last); a turn aimed at one still speaks as the bot.
  previousSessionIds?: string[];
  // Parallel conversations opened beside the main one (`sessionId`): they speak as the bot but team_send and the Kanban never aim at them.
  extraSessionIds?: string[];
  // Set by `team rotate`: the next turn starts a fresh session carrying the bot's handoff file. Cleared once it binds.
  rotatedAt?: number;
  profile: TeamProfile;
  model?: string;
  // Stored only for now: the automatic switch to it is a later slice.
  fallbackModel?: string;
  mode?: PermMode;
  effort?: Effort;
  // Absent = every skill / today's tool set. Empty skills also means every skill.
  skills?: string[];
  permissions?: BotPermissions;
  // Agent defined in a GitHub repo folder, synced read-only to the box (server/agent-source.ts).
  source?: AgentSource;
  sourceSync?: AgentSourceSync;
  createdAt: number;
  updatedAt: number;
}
export interface AgentSource { repo: string; path: string }
export interface AgentSourceSync { at: number; commit?: string; error?: string }
// What the browser may send: sessionId/createdAt/updatedAt/sourceSync are the server's.
export type TeamBotInput = Omit<TeamBot, 'sessionId' | 'rotatedAt' | 'createdAt' | 'updatedAt' | 'sourceSync'>;
// A bot's AskUserQuestion still waiting on the human. Persisted server-side
// (~/.cockpit/team-pending.json) so a question asked by a routine or a bot↔bot
// turn, with nobody watching, survives a reload and reaches another device.
export interface TeamPendingQuestion { botId: string; sessionKey: string; sessionId?: string; questions: ToolQuestion[]; at: number }
// A file in a bot's workspace (`~/.cockpit/bots/<id>/workspace`), path relative to it.
export interface BotFile { path: string; size: number; mtime: number }
// Aba Computador: não há VM por bot — o computador é esta máquina, e o que é do
// bot é o workspace. `preview` = últimas linhas do terminal dele, já sem bytes de
// controle; vazio quando o terminal ainda não existe ou o caller não é admin.
// `cwd`: caminho na box só para admin; student recebe o rótulo 'workspace'.
export interface BotComputer {
  cwd: string;
  files: number;
  bytes: number;
  truncated: boolean;
  termId: string;
  termAlive: boolean;
  preview: string[];
  live?: AgentLive;
}

// "Live computer" snapshot of a bot, derived server-side from its tool events.
// Everything here is already redacted and size-capped on the box.
export interface AgentLive {
  at?: number;
  status?: ToolCall['status'];
  step?: string;
  stepIndex?: number;
  stepTotal?: number;
  tool?: string;
  command?: string;
  file?: { path: string; diff: string; truncated: boolean; hidden?: boolean };
  terminal?: string[];
}
export interface TurnStats { costUsd?: number; durationMs?: number; numTurns?: number; model?: string }

// Agente de FUNDO (Task/Agent lançado em background): espelha o terminal com
// label + tempo decorrido + gasto de tokens ao vivo. tokens = cumulativo
// faturável (input+output+cache_creation, SEM cache read). startedAt vem do 1º
// evento do JSONL do agente; a UI tica o cronômetro client-side a partir dele.
export interface BgAgent {
  id: string;
  label: string;
  startedAt: number;
  tokens: number;
  status: 'running' | 'done' | 'failed';
  durationMs: number;
}
// Modelo concreto disponível na conta (de /v1/models). O cliente escolhe um id
// específico (ex: claude-opus-4-8); aliases opus/sonnet/haiku ainda valem como
// fallback antes da lista carregar.
export interface ModelInfo { id: string; displayName: string }

// Run slots of one box: `cap` is min(configured ceiling, what free memory allows), never below 1.
export interface CapacityInfo { live: number; cap: number; configCap: number; availMb: number }

export interface SysStats {
  cpu: number;                 // 0..100
  mem: { used: number; total: number };       // bytes
  gpu: { util: number; memUsed: number; memTotal: number } | null;
  disk: { used: number; total: number };       // bytes
  load: number;
  // Watchdog (#103): CPU e/ou RAM acima do teto por uma janela contínua. Só
  // alerta — não mata processo nenhum (a sessão real do usuário não é tocada).
  saturated?: { cpu: boolean; mem: boolean; seconds: number };
  // A deploy hold is on: new bot and cron turns wait until this instant (ms) at most.
  deployHoldUntil?: number;
}

// Health read-only do painel admin (DR-007). Só existência/contagem — nunca
// segredo. Auth-gate fica p/ depois; hoje protegido só por loopback.
export interface McpInfo { name: string; transport: string }
export interface CliInfo { name: string; present: boolean }
export interface PluginInfo { name: string; marketplace: string; version: string }
// Versão do `claude` que o spawn do Deck resolve (não a do PATH do supervisor).
export interface ClaudeCliInfo { version: string; path: string }
// bootCommit = código em execução; headCommit = código no disco. Diferentes = o
// processo está atrás da main e só um restart traz o fix pro ar.
export interface DeckPowerInfo { platform: 'windows' | 'wsl'; onCommand: string }
// power is set only on boxes that can be switched off from the app (Windows and WSL).
export interface DeckInfo { bootCommit: string; headCommit: string; inFlight: number; restartArmed: boolean; power?: DeckPowerInfo }

// Counts only: `detail` never leaves the box.
export interface IncidentGroup { kind: string; count24h: number; count7d: number; sessions7d: number; lastAt: string }
export interface IncidentSummary { since: string | null; groups: IncidentGroup[]; error?: boolean; triagerKey?: boolean }

export interface AdminHealth {
  claudeAuth: boolean;         // ~/.claude/.credentials.json existe?
  wsAuth: boolean;             // COCKPIT_TOKEN configurado? false = WS aberto a quem alcançar a porta

  mcpServers: string[];        // nomes dos MCP configurados (chaves, sem segredo)
  mcp: McpInfo[];              // MCP com transporte (stdio/sse/http), sem segredo
  sshKeys: number;             // chaves privadas em ~/.ssh
  sshHosts: string[];          // aliases Host do ~/.ssh/config (sem chave/host real)
  clis: CliInfo[];             // CLIs no PATH (git/gh/docker/tmux/…)
  installable: string[];       // CLIs que o admin pode instalar (allow-list npm-global)
  envTokens: string[];         // NOMES de env que parecem token/segredo (nunca valor)
  tmuxSessions: string[];      // sessões tmux ativas
  plugins: PluginInfo[];       // plugins instalados (~/.claude/plugins), sem segredo
  sessions: number;            // JSONL no projectsDir
  memories: number;            // .md no memoryDir
  skills: number;              // dirs em skillsDir
  node: string;                // process.version
  uptimeSec: number;           // uptime do backend
  pid: number;
  host: string;
  port: number;
  permissionMode: string;
  disk: { used: number; total: number };
  claudeCli: ClaudeCliInfo;
  deck: DeckInfo;
}

// Conta no painel admin (T3). agentOnline = a VPS daquela conta está pareada agora.
// is_admin é flag de banco (setada só por root); root vem do ENV, não aparece aqui.
export interface AccountSummary { id: string; email: string; isAdmin: boolean; agentOnline: boolean }

// Feature "graph" (rota /graph): knowledge graph de um repo via graphify (AST
// tree-sitter, local). GraphMeta = card na lista; GraphData = payload projetado
// pro renderizador canvas (só o que a viz usa, já com teto de nós/arestas).
export interface GraphMeta { id: string; label: string; nodes: number; edges: number; mtime: number; ratio?: number }
export interface GraphNode {
  id: string;
  label: string;
  community: number;
  communityName?: string;
  file?: string;
  loc?: string;
  fileType?: string;
  repo?: string; // presente só no grafo global (merge de apps) — de qual app é o nó
  deg: number; // grau (nº de arestas) — dimensiona o raio e prioriza no corte
}
export interface GraphEdge { source: string; target: string; relation: string; confidence: 'EXTRACTED' | 'INFERRED' }
export interface GraphData {
  directed: boolean;
  nodes: GraphNode[];
  edges: GraphEdge[];
  communities: { id: number; name: string }[];
  truncated: boolean;   // true = a viz mostra um subconjunto (grafo maior que o teto)
  totalNodes: number;
  totalEdges: number;
}

// Pontos: ledger vivo de pontuação (story points). A IA registra ao terminar uma
// task (evento create); o usuário corrige (correct) sem sobrescrever — o histórico
// prevalece (append-only). PointsEvent = uma linha do ledger; PointsEntry = a
// projeção dobrada (valor atual + trilha de procedência).
export interface PointsEvent {
  id: string;
  entryId: string;
  kind: 'create' | 'correct' | 'note' | 'delete';
  title?: string;
  points?: number;
  description?: string;
  by: 'agent' | 'user';
  at: number;
}
export interface PointsHistoryItem {
  kind: 'create' | 'correct' | 'note' | 'delete';
  points?: number;
  description?: string;
  by: 'agent' | 'user';
  at: number;
}
export interface PointsEntry {
  entryId: string;
  title: string;
  points: number;          // valor ATUAL (último create/correct)
  originalPoints: number;  // o do create
  description?: string;
  createdAt: number;
  updatedAt: number;
  by: 'agent' | 'user';    // quem CRIOU a entry
  corrected: boolean;      // points !== originalPoints
  history: PointsHistoryItem[];
  deleted: boolean;        // sempre false no payload visível (deletadas somem do fold)
}

// Snapshot financeiro do DFL (schemas work + payments), derivado FORA do request
// path por um sync que roda dfl-auth+PostgREST e escreve ~/.cockpit/dfl-points.json
// já filtrado só pro Samuel. O Deck só LÊ o arquivo — nenhum segredo cruza pro
// cliente. Árvore projeto›épico›delivery›task; cada task classificada em
// pago/aberto/a-fazer pela reconciliação com invoice_items (source_id = task.id).
export type DflTaskStatus = 'paid' | 'open' | 'todo';
export interface DflTaskNode {
  id: string;
  name: string;
  points: number;
  status: DflTaskStatus;   // DERIVADO: pago (faturado) / aberto (done, não faturado) / a-fazer
  rawStatus: string;       // status cru do DFL (done, to_do, …)
  amountCents: number;     // pago = do invoice_item; aberto/a-fazer = points × price_per_point
  ledgerEntryId?: string;  // reconciliação futura com o ledger local (points.jsonl)
  // epoch ms de work.tasks.updated_at (quando o dado cru trouxe um valor parseável).
  // Usado pelo sync Kanban<->DFL (server/canvas/dfl-status-sync.ts) pra decidir se
  // uma mudança de status no DFL é mais nova que a última mudança local do card.
  updatedAt?: number;
}
export interface DflDeliveryNode {
  id: string;
  name: string;
  status: string;
  pricePerPoint: number;
  transactionId?: string;
  tasks: DflTaskNode[];
  points: number;
  amountCents: number;
}
export interface DflEpicNode {
  id: string;
  name: string;
  status: string;
  deliveries: DflDeliveryNode[];
  points: number;
  amountCents: number;
}
export interface DflProjectNode {
  id: string;
  name: string;
  epics: DflEpicNode[];
  points: number;
  amountCents: number;
}
export interface DflInvoiceItem {
  title: string;
  points: number;
  amountCents: number;
}
export interface DflInvoice {
  id: string;
  referenceMonth: string;
  status: string;
  totalPoints: number;
  totalAmountCents: number;
  paidAt?: string | null;
  transactionId?: string | null;
  items: DflInvoiceItem[];   // linhas da fatura (source = task); pra detalhe expansível
}
export interface DflTotals {
  paidPoints: number;
  paidAmountCents: number;
  openPoints: number;
  amountOpenCents: number;
  todoPoints: number;
  totalPoints: number;
}
export interface DflPointsSnapshot {
  projects: DflProjectNode[];
  invoices: DflInvoice[];
  totals: DflTotals;
  pricePerPoint: number;   // referência default (fallback quando delivery não tem)
  syncedAt: number;        // epoch ms do último sync bem-sucedido
  stale: boolean;          // DERIVADO no server: sync velho demais
}

export type ClaudeLoginState = 'waiting-url' | 'url' | 'verifying' | 'done' | 'error';

// optimistic = set by the client on start, cleared by the first real server frame.
export interface ClaudeAccount { loggedIn: boolean; email?: string; orgName?: string; authMethod?: string }
export interface ClaudeLoginView { state: 'idle' | ClaudeLoginState; url?: string; error?: string; optimistic?: boolean }

export type ClientMsg =
  // skills = ids das skills SELECIONADAS p/ este prompt (subconjunto de SkillMeta.id).
  // Vazio/ausente = todas ativas (default fail-open). O backend nega via permission
  // rule as NÃO-selecionadas (--disallowedTools Skill(id)); ver buildArgs.
  // auto = envio disparado por automação do cliente (flush de fila), não por ação
  // direta do usuário: o servidor estaciona autos enquanto aguarda resposta de
  // AskUserQuestion, senão o flush rouba o card de escolha.
  | { t: 'send'; sessionKey: string; sessionId?: string; text: string; msgId?: string; mode?: PermMode; model?: string; effort?: Effort; maxBudgetUsd?: number; bypass?: boolean; skills?: string[]; mcps?: string[]; auto?: boolean; allowWorkflow?: boolean }
  | { t: 'accounts-list' }
  | { t: 'set-admin'; accountId: string; admin: boolean }
  // Harness de orquestração próprio — motor à parte, ver shared HarnessTaskView.
  | { t: 'harness-get' }
  | { t: 'harness-run'; prompt: string; model: HarnessModelChoice; context?: HarnessContext }
  | { t: 'stop'; sessionKey: string }
  // Heartbeat app-level: o cliente manda ping e espera pong. Um socket meio-aberto
  // (relay/NAT dropou sem FIN, laptop dormiu) segue "OPEN" pro browser sem disparar
  // onclose — o pong é o único sinal de que o ida-e-volta ainda vive.
  | { t: 'ping' }
  | { t: 'client-visibility'; hidden: boolean }
  // The relay's box list, forwarded by the tab so the box can describe its siblings
  // in the Deck context of the sessions it spawns (boxes never get it from the relay).
  | { t: 'box-roster'; boxes: RosterBox[] }
  | { t: 'list' }
  // Resume (mobile): reemite o estado durável (busy/rate/plan-usage/models +
  // sessions) que o CLI só manda durante um run, sem depender de eventos perdidos.
  | { t: 'sync' }
  // Só o uso do plano, sem o resto do snapshot: o `sync` varre o diretório de
  // sessões inteiro, caro demais pra abrir um popover.
  // `force` = o usuário clicou: ler agora, sem esperar o espaçamento do poll.
  | { t: 'plan-usage-get'; force?: boolean }
  // Mesmo contrato, conta do Grok (créditos do período, não janela de 5h).
  | { t: 'grok-usage-get'; force?: boolean }
  // `chainOnly` = o usuário PEDIU a visão resumida; sem ele o servidor pode servir
  // a timeline completa quando a cadeia ativa colapsou (pós-/compact).
  | { t: 'open'; sessionId: string; chainOnly?: boolean }
  // `before` = id da mensagem mais antiga que o cliente já tem. O servidor devolve
  // a página imediatamente ANTERIOR a ela e o cliente prepende — cada frame tem
  // tamanho fixo, então dá pra paginar até o começo de uma sessão de 27k mensagens
  // sem nunca mandar um payload gigante.
  | { t: 'open-full'; sessionId: string; before?: string }
  | { t: 'hide'; sessionId: string }
  | { t: 'unhide'; sessionId: string }
  | { t: 'purge'; sessionId: string }
  | { t: 'set-meta'; sessionId: string; title?: string; summary?: string }
  // Lane de maratona: a sessão marcada roda trabalho longo e desacompanhado, com
  // teto de vida e de retomada próprios.
  | { t: 'set-marathon'; sessionKey: string; on: boolean }
  | { t: 'list-archived' }
  | { t: 'search'; q: string }
  | { t: 'ctx-list' }
  | { t: 'ctx-open'; id: string }
  | { t: 'mem-list' }
  | { t: 'mem-save'; memory: MemoryInput }
  | { t: 'mem-delete'; id: string }
  | { t: 'notes-get' }
  | { t: 'notes-save'; text: string }
  // Drop privado (admin-only, fora do STUDENT_ALLOWED): entrega segredo/script à
  // box do agente sem passar pelo chat. `drop-put` responde SÓ a referência — o
  // conteúdo nunca volta, senão ele entraria no estado do cliente e derrotaria o
  // propósito. `drop-open` é o último recurso, explícito.
  // `encoding: 'base64'` = binary file (.p8, .p12, images). Absent = UTF-8 text, the
  // original frame, so text drops keep working against agents that predate it.
  | { t: 'drop-put'; slug: string; content: string; ttlMs?: number; encoding?: 'base64' }
  | { t: 'drop-list' }
  | { t: 'drop-open'; slug: string }
  | { t: 'drop-rm'; slug: string }
  // Box vault (root-only): write-only values, list returns names + metadata.
  | { t: 'vault-put'; name: string; value: string; agents?: string[] }
  | { t: 'vault-list' }
  | { t: 'vault-rm'; name: string }
  | { t: 'points-get' }
  | { t: 'points-add'; title: string; points: number; description?: string }
  | { t: 'points-correct'; entryId: string; points: number }
  | { t: 'points-note'; entryId: string; description: string }
  | { t: 'points-delete'; entryId: string }
  // Snapshot financeiro DFL: owner-only por construção. NÃO entra no STUDENT_ALLOWED
  // (authz default-deny) e a resposta é UNICAST send(ws), nunca broadcast global —
  // dado financeiro não pode fazer fan-out cego. sync = pede refresh ao vivo agora.
  | { t: 'points-dfl-get' }
  | { t: 'points-dfl-sync' }
  // Escritas no DFL prod: só chegam aqui via authorize (admin) E o handler exige
  // localOnly (box do dono). Vão pelo caminho sancionado do DFL num processo filho —
  // o token nunca cruza pro WS/cliente. reqId ecoa na resposta pra a UI casar.
  | { t: 'points-dfl-change'; reqId: string; taskId: string; taskName: string; currentPoints: number; newPoints: number; reason?: string }
  | { t: 'points-dfl-invoice'; reqId: string; deliveryId: string; deliveryName: string; projectId?: string | null; projectName?: string | null; referenceMonth: string; pricePerPoint: number; tasks: { id: string; title: string; points: number; deliveryId?: string; deliveryName?: string }[] }
  // Kanban<->DFL card link (opt-in, DFL-area cards only — server re-derives
  // the card's area itself from EVERY linked context/session, unanimously,
  // never trusts the client; see server/canvas/dfl-link.ts's
  // cardLinksAreUnanimouslyDfl). 'link' points a card at an EXISTING task (id
  // comes from the already-fetched DflPointsSnapshot); 'create-link' creates
  // a new task under a delivery THEN links it, in one sanctioned write.
  // `confirm: true` is REQUIRED on both — the UI shows the exact
  // title/why/what that will reach DFL before this is sent, and the server
  // independently rejects a request without it (never trusts a client that
  // skipped the confirm step). `why`/`what` are explicit, user-typed text —
  // NEVER the card's raw `prompt` (that could carry personal content). 'unlink'
  // is always local-only — never deletes the DFL task, no confirm needed.
  | { t: 'dfl-task-link'; reqId: string; cardId: string; taskId: string; confirm: true }
  | { t: 'dfl-task-create-link'; reqId: string; cardId: string; taskName: string; epicId: string; deliveryId: string; why: string; what: string; confirm: true }
  | { t: 'dfl-task-unlink'; cardId: string }
  // A human explicitly confirming a queued review/done push (statusNeedsHumanConfirm
  // in shared/canvas.ts) actually reaches DFL — review/done feed DFL's
  // billing surface, so an automatic card move/agent auto-move never writes
  // on its own; this is the only path that does for those two statuses.
  | { t: 'dfl-task-confirm-sync'; reqId: string; cardId: string }
  // Botão "criar tasks com agente": dispara um turno autônomo que registra o
  // trabalho no DFL. Não escreve nada sozinho aqui — quem escreve é o agente,
  // pelas tools dele. Os tetos viajam junto pra o prompt citar o valor vigente.
  // target 'drafts' = the agent stages the structure in the Deck (deck-drafts) instead.
  | { t: 'pontos-agent-tasks'; reqId: string; note: string; epicCapCents: number; monthCapCents: number; pointValue: number; target?: 'dfl' | 'drafts' }
  // Staged DFL epics (~/.cockpit/dfl-drafts.json). Same class as the finance
  // snapshot: outside STUDENT_ALLOWED and pushed only to finance sockets. Nothing
  // here touches DFL — only the dispatched agent writes there.
  | { t: 'drafts-get' }
  | { t: 'drafts-op'; op: DraftOp }
  | { t: 'ctx-install'; slug: string; title: string; body: string }
  | { t: 'session-handoff'; sessionId: string }
  // Afunilamento em lote: destila as sessões paradas num contexto só e arquiva.
  // A lista vem da UI (que sabe favoritas/rodando); o servidor ainda a capa.
  | { t: 'sessions-funnel'; sessionIds: string[] }
  | { t: 'skill-install'; slug: string; title: string; body: string }
  | { t: 'crons-get' }
  | { t: 'cron-save'; cron: Cron }
  | { t: 'cron-delete'; id: string }
  | { t: 'cron-run'; id: string }
  | { t: 'blocker-get' }
  | { t: 'blocker-add'; reqId: string; owner: string; text: string }
  | { t: 'blocker-done'; reqId: string; id: string }
  | { t: 'blocker-push-subscribe'; endpoint: string }
  | { t: 'team-get' }
  | { t: 'team-save'; bot: TeamBotInput }
  | { t: 'team-delete'; id: string }
  | { t: 'team-sync-source'; id: string }
  // One chunk (<=600 chars) rendered to mp3 by the box; answered by tts-audio or tts-error with the same reqId.
  | { t: 'tts'; reqId: string; text: string }
  | { t: 'stt-token'; reqId: string }
  | { t: 'agent-build'; reqId: string; history: { role: 'user' | 'assistant'; text: string }[]; draft: { name: string; label: string; instructions: string; skills: string[] } }
  | { t: 'team-messages-get'; botId?: string; peer?: string; before?: number; limit?: number }
  | { t: 'team-pause-set'; paused: boolean }
  | { t: 'village-get' }
  | { t: 'village-config'; enabled?: boolean; dailyCap?: number }
  | { t: 'village-dry' }
  | { t: 'team-rotate'; botId: string; allowNoHandoff?: boolean }
  | { t: 'team-meeting-start'; question: string; participantIds: string[]; moderatorId: string }
  | { t: 'team-meetings-get' }
  | { t: 'heavy-run'; repo: string; branch: string; dir?: string; command: string; requestedBy?: string }
  | { t: 'heavy-cancel'; id: string }
  | { t: 'heavy-get' }
  | { t: 'heavy-switch'; paused: boolean }
  | { t: 'team-state-get'; followUpHours?: number }
  | { t: 'team-talk-get'; botId: string; recording?: boolean }
  | { t: 'team-watch-get'; botId: string }
  | { t: 'team-watch-stop' }
  | { t: 'team-talk-send'; botId: string; text: string; msgId: string; recording?: boolean }
  | { t: 'team-files-get'; botId: string }
  | { t: 'team-file-get'; botId: string; path: string }
  | { t: 'team-file-put'; botId: string; path: string; text: string; baseMtime?: number }
  | { t: 'team-ws-log-get'; botId: string }
  | { t: 'team-ws-diff-get'; botId: string; hash: string }
  | { t: 'team-ws-restore'; botId: string; hash: string; path: string }
  | { t: 'team-ws-sync' }
  | { t: 'team-ws-repos-get' }
  | { t: 'team-ws-connect'; repo: string }
  | { t: 'session-file-get'; sessionId: string; path: string }
  | { t: 'deliverables-get' }
  // Admin only: what the pending deploy waits on (server/deploy-wait.ts).
  | { t: 'deploy-wait-get' }
  | { t: 'deliverable-get'; path: string }
  | { t: 'team-computer-get'; botId: string }
  | { t: 'team-wall-get' }
  | { t: 'village-panel-get' }
  | { t: 'team-message-resend'; id: string; confirmed?: boolean }
  | { t: 'team-held-get' }
  | { t: 'team-held-deliver'; id: string; confirmed?: boolean }
  | { t: 'team-held-discard'; id: string }
  | { t: 'planner-task-assign'; id: string; botId: string }
  | { t: 'skill-list' }
  | { t: 'versions-list'; kind: VersionKind; id: string }
  | { t: 'versions-diff'; kind: VersionKind; id: string; from: string; to: string }
  | { t: 'versions-restore'; kind: VersionKind; id: string; version: string }
  | { t: 'skill-open'; id: string }
  | { t: 'registry-get'; refresh?: boolean }
  | { t: 'registry-install'; reqId: string; items: RegistryRef[] }
  | { t: 'usage-list' }
  | { t: 'refresh-models' }
  | { t: 'claude-login-start' }
  | { t: 'claude-login-code'; code: string }
  | { t: 'claude-login-cancel' }
  | { t: 'claude-account-get' }
  | { t: 'claude-logout' }
  | { t: 'mcps-get' }
  | { t: 'connections-get' }
  // Lists the models of an OpenAI-compatible endpoint. The key is used once and never stored, logged or echoed.
  | { t: 'provider-probe'; endpoint: string; key?: string }
  | { t: 'claude-import-scan'; path?: string }
  | { t: 'claude-import-apply'; path?: string; kinds: ImportKind[] }
  | { t: 'admin-health' }
  | { t: 'incidents-get' }
  // Machine health (shared/box-health.ts): a fresh report, and one tiny real prompt.
  | { t: 'box-health-get' }
  | { t: 'box-smoke-test' }
  // Admin write-ops no host (#162, DR-023). Gated por role admin (authorize) e —
  // p/ cli-install (RCE) — por loopback (CONFIG.localOnly) no dispatch. Valor de
  // token nunca volta; só o nome aparece em health.envTokens.
  | { t: 'admin-env-set'; name: string; value: string }
  | { t: 'admin-env-unset'; name: string }
  | { t: 'admin-mcp-add'; name: string; command?: string; url?: string }
  | { t: 'admin-mcp-remove'; name: string }
  | { t: 'admin-cli-install'; name: string }
  // Atualiza o CLI do Claude (`claude update`) e reinicia o Deck pelos scripts de
  // deploy do repo. Só loopback: fora dele o admin não reinicia a box de um fellow.
  | { t: 'admin-cli-update' }
  | { t: 'admin-deck-restart'; mode: 'idle' | 'now' }
  | { t: 'admin-deck-off'; force?: boolean }
  // Owner-only, sent over a connection that targets the box itself (shared/box-power.ts).
  | { t: 'box-power-set'; action: BoxPowerAction; confirm?: true; force?: true }
  // External ACP agents (shared/agents.ts). Admin-only by authorize's default-deny;
  // a custom command is a subprocess the box will spawn: root-only (relay) on the
  // owner's own box (engine), validated in server/agents/custom-agent.ts.
  | { t: 'agents-get' }
  | { t: 'agent-connect'; preset: string }
  | { t: 'agent-add-custom'; id: string; name: string; command: string; args: string[]; install?: string; login?: string }
  | { t: 'agent-probe-draft'; id: string; name: string; command: string; args: string[] }
  | { t: 'agent-remove'; id: string }
  | { t: 'agent-test'; id: string }
  | { t: 'byo-keys-get' }
  | { t: 'byo-key-set'; provider: string; key: string }
  | { t: 'byo-key-remove'; provider: string }
  | { t: 'upload-chunk'; uploadId: string; sessionKey: string; name: string; seq: number; total: number; dataB64: string; clientId?: string }
  | { t: 'att-open'; path: string }
  | { t: 'term-open'; termId: string; cols: number; rows: number; watch?: string; botId?: string } // watch = session uuid to follow live; botId = abre no workspace do bot (o servidor resolve o caminho)
  | { t: 'term-input'; termId: string; data: string }
  | { t: 'term-resize'; termId: string; cols: number; rows: number }
  | { t: 'term-detach'; termId: string }
  | { t: 'term-close'; termId: string }
  | { t: 'term-list' }
  | { t: 'term-resume'; termId: string; watch: string } // ctrl-c the follower, then `claude --resume <watch>`
  | { t: 'graph-list' }
  | { t: 'graph-build'; repo: string }
  | { t: 'graph-open'; id: string }
  | { t: 'graph-query'; id: string; question: string; budget?: number }
  | { t: 'graph-node-op'; id: string; op: 'explain' | 'affected' | 'path'; a: string; b?: string }
  | { t: 'graph-delete'; id: string }
  | { t: 'canvas-get' }
  // Cheap identity-only read (readOrchestrator: a small local file, no
  // transcript rescan) — so the normal chat view's "this is the
  // Orchestrator" banner doesn't have to pull in the whole canvas-get graph
  // build (~15-25s on a cold rescan) just to know one sessionId.
  | { t: 'orchestrator-get' }
  // "Em andamento" panel in the dock — polled only while it's open and
  // expanded (see useOrchestratorActivity), not on every reconnect.
  | { t: 'orchestrator-activity-get' }
  | { t: 'canvas-term-stats'; sessions: string[]; terms: string[] }
  // A CardEditor reuse-pool lookup (session-reuse.ts): just the transcript
  // TAIL's last usage for ids that mostly never had an open window — a
  // SEPARATE, lightweight message on purpose, never 'canvas-term-stats'
  // itself, so it can never touch that message's per-socket CPU sample store
  // (collectTermStats' eviction sweep would otherwise drop the window
  // poller's own entries every round this fires — review #597 follow-up
  // point 2) or join running-session ids into an area-usage computation fed
  // by zeroed cpu.
  | { t: 'canvas-ctx-stats'; sessions: string[] }
  // Kanban drawer: last assistant message + PR/links read from one transcript.
  | { t: 'canvas-session-peek'; sessionId: string }
  | { t: 'canvas-pos'; pos: Record<string, CanvasPos> }
  | { t: 'canvas-pos-reset' }
  | { t: 'canvas-card-save'; card: CanvasCard }
  | { t: 'canvas-card-delete'; id: string }
  | { t: 'planner-get' }
  | { t: 'planner-task-save'; task: PlannerTask }
  | { t: 'planner-task-ready'; id: string; ready: boolean }
  | { t: 'planner-task-delete'; id: string }
  | { t: 'planner-reorder'; moves: PlannerMove[] }
  | { t: 'planner-task-handoff'; id: string; handoff: Omit<TaskHandoff, 'at'> }
  // Kanban session item (src/routes/canvas/kanban-items.ts): user override on
  // a session's derived status — drag onto a column or "marcar completo".
  | { t: 'canvas-session-status'; sessionId: string; status: CardStatus }
  // Done column bulk triage ("completar antigos (N)", canvas review item 2):
  // the SAME override as 'canvas-session-status', applied to every id at once
  // through ONE board write (server/canvas/board.ts setSessionStatusMany) —
  // 208 stale items used to cost 208 round-trips and 208 disk writes.
  | { t: 'canvas-session-status-bulk'; sessionIds: string[]; status: CardStatus }
  // Kanban drawer "ocultar" — board-persisted (canvas review item 2), not the
  // old per-device localStorage list; a hide made on one device holds on every
  // other. `unhide-all` is the drawer's "mostrar tudo" — clears the whole list.
  | { t: 'canvas-session-hide'; sessionId: string }
  | { t: 'canvas-session-unhide-all' }
  | { t: 'canvas-flow-save'; flow: CanvasFlow }
  | { t: 'canvas-flow-delete'; id: string }
  | { t: 'canvas-budget-save'; area: string; budget: AreaBudget }
  // Bench: compila um componente de outro repo num bundle autocontido pro iframe
  // do chat. `repo` é SLUG de registro do servidor, nunca caminho — caminho vindo
  // do cliente seria leitura arbitrária de arquivo.
  | { t: 'bench-build'; buildId: string; repo: string; code: string }
  // PR hub (/prs): the owner's PRs via the box's `gh`. Merge re-reads the PR on
  // the server and enforces the risk gate there — the client's confirm is a hint.
  | { t: 'prs-get'; force?: boolean }
  | { t: 'prs-detail-get'; url: string }
  | { t: 'prs-diff-get'; url: string }
  | { t: 'prs-session-get'; sessionId: string; hydrate?: boolean }
  | { t: 'prs-merge'; reqId: string; url: string; confirmText?: string }
  // Fila estacionada (overnight): mesma carga do 'send', mas o servidor persiste e
  // o drainer dispara assim que a sessão fica ociosa (sem olhar quota). queue-get pede
  // o snapshot atual; add/remove/move/clear gerenciam a fila; set-paused liga/desliga
  // a pausa manual (única trava do drainer).
  | { t: 'queue-add'; sessionKey: string; sessionId?: string; text: string; mode?: PermMode; model?: string; effort?: Effort; maxBudgetUsd?: number; bypass?: boolean; skills?: string[]; mcps?: string[] }
  | { t: 'queue-remove'; sessionKey: string; id: string }
  | { t: 'queue-edit'; sessionKey: string; id: string; text: string }
  | { t: 'queue-move'; sessionKey: string; id: string; dir: -1 | 1 }
  | { t: 'queue-clear'; sessionKey: string }
  | { t: 'queue-set-paused'; paused: boolean }
  | { t: 'queue-retry'; sessionKey: string; id: string }
  | { t: 'queue-retarget'; sessionKey: string; model: string }
  // Descarta a pergunta pendente que está segurando a fila desta sessão e drena na
  // hora. É o "mesmo assim" do usuário: sem isto, só a resposta dele destrava.
  | { t: 'queue-force'; sessionKey: string }
  // Dispara o item AGORA sem esperar a sessão liberar: o servidor forka o
  // transcript do chat (--fork-session) e roda o prompt num chat paralelo, então o
  // turno em andamento continua intacto. `model` sobrescreve só este disparo.
  | { t: 'queue-run-bg'; sessionKey: string; id: string; model?: string }
  // Fura a fila: joga o item pro topo e MATA o turno em andamento pra ele subir no
  // lugar. Oposto do run-bg, que preserva o turno atual e roda em paralelo — aqui
  // o usuário quer TROCAR o que está rodando agora.
  | { t: 'queue-run-now'; sessionKey: string; id: string }
  | { t: 'queue-get' }
  // Aceita a oferta de retomada de um turno que morreu e NÃO foi retomado sozinho
  // (sinal externo, teto de contexto, tentativas esgotadas, sem token). O servidor
  // guarda a config do turno morto, então o clique vale um `--resume` de verdade.
  | { t: 'resume-run'; sessionKey: string }
  // Card do canvas rodando em modo "fork" (session-reuse.ts): dispara AGORA num
  // chat paralelo que herda o transcript inteiro de `parentSessionId`
  // (--fork-session), sem tocar o turno do pai. Mesma base de queue-add +
  // queue-run-bg (server/ws/dispatch.ts), só que num round-trip só — o cliente
  // já sabe o cardId e precisa do forkId de volta pra ligar o card e abrir o
  // terminal na hora.
  | { t: 'canvas-card-fork'; parentSessionId: string; cardId: string; text: string; mode?: PermMode; model?: string; effort?: Effort; maxBudgetUsd?: number; bypass?: boolean; skills?: string[]; mcps?: string[] };

// Capabilities da conexão (DR-011). role = papel do ator (hoje sempre admin em
// loopback; Fase 2 vem do token). canBypass = se o servidor permite o toggle de
// bypass (env opt-in + admin + loopback). A UI só mostra o switch quando true.
// role: engine Role no loopback ('admin'|'student'); AccountRole no T3
// ('root'|'admin'|'fellow'). Privilegiado = 'admin'|'root'.
// clientVisibility: this agent understands client-visibility. An older student agent answers
// any unknown frame with "sem permissão", so the client only sends it when this is true.
// canTerminal: this box serves the raw terminal to this account; absent = an older box or relay.
export type Caps = { role: 'root' | 'admin' | 'fellow' | 'student'; canBypass: boolean; canTerminal?: boolean; clientVisibility?: boolean };

export type ServerMsg =
  | { t: 'caps'; caps: Caps }
  | { t: 'mcp-servers'; servers: string[] }  // nomes dos MCP disponíveis (~/.claude.json, servers do projeto do workdir e conectores claude.ai), p/ o seletor por sessão; default = nenhum carregado
  // Esta box tem uma conta Anthropic conectada (OAuth ou ANTHROPIC_API_KEY)? Sem
  // isso o `claude` nem inicia, então a UI avisa que nada vai rodar até conectar.
  // É fato do ENGINE (a VPS), não do viewer — por isso vai à parte do caps, que
  // o agente T3 não reanuncia.
  | { t: 'claude-auth'; ready: boolean }
  | { t: 'claude-account'; account: ClaudeAccount | null }
  | { t: 'agent-health'; health: BoxHealth }
  | ({ t: 'box-smoke' } & SmokeResult)
  | { t: 'claude-login'; state: ClaudeLoginState; url?: string; error?: string }
  // Relay T3 (DR-023): a VPS pareada da conta está online/offline. O browser usa
  // pra mostrar o dashboard de pareamento quando não há agente atendendo.
  | { t: 'agent-online' }
  | { t: 'agent-offline' }
  // Lean turn-end signal for peeks: no text, read only by other-box watchers.
  | { t: 'turn-summary'; sessionKey: string; sessionId: string; ok: boolean }
  | { t: 'pong' }  // resposta ao ping do cliente — prova que o socket ainda faz ida-e-volta
  | { t: 'sessions'; items: SessionMeta[] }
  | { t: 'archived'; items: SessionMeta[] }
  | { t: 'search-results'; q: string; items: SessionMeta[] }
  | { t: 'session-summary'; sessionId: string; summary: string }
  | { t: 'contexts'; items: ContextMeta[] }
  | { t: 'memories'; items: Memory[] }
  | { t: 'notes'; text: string }
  // `content` preenchido SÓ em resposta a drop-open. No put a referência viaja
  // sozinha (caminho/bytes/sha256) — o segredo não volta pro cliente.
  | { t: 'drop'; ref: DropRef; content?: string }
  | { t: 'drops'; items: DropRef[] }
  | { t: 'vault'; items: VaultItem[] }
  | { t: 'points'; entries: PointsEntry[]; total: number }
  // snapshot = null quando o sync ainda não rodou (nada em ~/.cockpit/dfl-points.json).
  | { t: 'points-dfl'; snapshot: DflPointsSnapshot | null }
  | { t: 'points-dfl-syncing' }
  | { t: 'drafts'; items: DflDraft[] }
  // Resultado de uma escrita DFL (change/invoice). reqId casa com o pedido; a UI
  // mostra sucesso/erro e um resync empurra o snapshot novo pelo watcher.
  | { t: 'points-dfl-write'; reqId: string; kind: 'change' | 'invoice' | 'agent'; ok: boolean; message?: string }
  // Resultado de dfl-task-link/dfl-task-create-link. reqId casa com o pedido;
  // sucesso já vem acompanhado de um canvas-board com o card.dfl atualizado.
  | { t: 'dfl-task-write'; reqId: string; ok: boolean; message?: string; taskId?: string }
  | { t: 'crons'; items: Cron[] }
  | { t: 'team'; bots: TeamBot[] }
  | { t: 'team-messages'; items: TeamMessage[]; botId?: string; peer?: string; before?: number }
  | { t: 'team-message'; item: TeamMessage }
  | { t: 'team-held'; items: HeldTeamMessage[]; error?: string }
  | { t: 'team-paused'; paused: boolean }
  | { t: 'village'; village: VillageView }
  | { t: 'village-plan'; plan: VillagePlanView }
  | { t: 'team-rotate-result'; botId: string; ok: boolean; error?: string; words?: number }
  | { t: 'team-meetings'; items: TeamMeeting[] }
  | { t: 'team-state'; state: TeamState }
  | { t: 'team-wall'; wall: TeamWall }
  | { t: 'village-panel'; panel: VillagePanel }
  | { t: 'village-alert'; alert: PanelAlert }
  | { t: 'team-talk'; talk: TalkPayload }
  | { t: 'team-talk-chunk'; botId: string; msgId?: string; chunk: TalkChunkPayload }
  | { t: 'team-watch'; botId: string; state: WatchState; items: WatchItem[]; message?: string }
  | { t: 'team-watch-chunk'; botId: string; chunk: WatchChunk }
  | { t: 'team-meeting'; item: TeamMeeting }
  | { t: 'heavy'; executor: ExecutorState; jobs: HeavyJob[] }
  | { t: 'team-pending'; items: TeamPendingQuestion[] }
  | { t: 'blockers'; items: Blocker[]; failed?: boolean; pushKey?: string }
  | { t: 'blocker-result'; reqId: string; ok: boolean; id?: string; created?: boolean; recovered?: string; error?: string }
  | { t: 'team-files'; botId: string; items: BotFile[]; error?: string }
  | { t: 'team-file'; botId: string; path: string; mime?: string; size?: number; mtime?: number; dataB64?: string; error?: string }
  | { t: 'deploy-wait'; wait: DeployWait | null }
  | { t: 'deliverables'; items: BotFile[]; error?: string }
  | { t: 'deliverable'; path: string; mime?: string; size?: number; mtime?: number; dataB64?: string; error?: string }
  | { t: 'team-file-saved'; botId: string; path: string; ok: boolean; mtime?: number; error?: string }
  | { t: 'team-ws-log'; botId: string; items: WsCommit[]; status: WsRepoStatus; error?: string }
  | { t: 'team-ws-diff'; botId: string; hash: string; files: WsDiffFile[]; patch: string; error?: string }
  | { t: 'team-ws-restored'; botId: string; path: string; ok: boolean; error?: string }
  | { t: 'team-ws-status'; status: WsRepoStatus; conflicts?: WsConflict[]; error?: string }
  | { t: 'team-ws-repos'; repos: string[]; error?: string }
  | { t: 'session-file'; sessionId: string; path: string; mime?: string; size?: number; dataB64?: string; truncated?: boolean; error?: string }
  | { t: 'team-computer'; botId: string; computer?: BotComputer; error?: string }
  | { t: 'context'; id: string; title: string; body: string }
  | { t: 'models'; models: ModelInfo[] }
  | { t: 'agents'; items: AgentView[]; presets: AgentPreset[]; customAllowed: boolean }
  | { t: 'byo-keys'; items: ByoKeyView[]; ok?: boolean; message?: string }
  | { t: 'agent-test-result'; id: string; ok: boolean; status: AgentStatus; message: string }
  | { t: 'agent-custom-result'; ok: boolean; message: string; field?: AgentCustomField; id?: string }
  | { t: 'agent-draft-result'; ok: boolean; status: AgentStatus; message: string; field?: AgentCustomField }
  | { t: 'skills'; items: SkillMeta[] }
  | { t: 'versions'; kind: VersionKind; id: string; items: VersionMeta[] }
  | { t: 'versions-diff'; kind: VersionKind; id: string; from: string; to: string; ok: boolean; diff: string; message?: string }
  | { t: 'versions-restore-result'; kind: VersionKind; id: string; ok: boolean; message: string }
  | { t: 'skill'; id: string; name: string; body: string }
  | { t: 'registry'; catalog: RegistryCatalog | null; error?: string }
  | { t: 'registry-install-result'; reqId: string; ok: boolean; installed: string[]; skipped: string[]; error?: string }
  // sessionKey ecoa a sessão que PEDIU o upload: o mapa clientId->sessão do front é
  // in-memory e some no reload, e sem ele o ack tardio carimba o anexo no chat aberto.
  | { t: 'uploaded'; name: string; path: string; text?: string; s3url?: string; clientId?: string; sessionKey?: string }
  | { t: 'install-result'; kind: 'context' | 'skill'; ok: boolean; id?: string; error?: string }
  // Resultado do handoff de sessão lotada: contextId é o .md gravado em Contextos.
  // `fromTitle` = título da sessão migrada, pra o chat novo se chamar pelo
  // trabalho e não pela primeira fala (que é o prompt de retomada).
  | { t: 'handoff-result'; sessionId: string; ok: boolean; contextId?: string; fromTitle?: string; error?: string }
  // Resultado do afunilamento: contextId é o dossiê gravado em Contextos (ausente
  // quando nenhuma das sessões tinha conversa), archived = quantas saíram do sidebar.
  | { t: 'funnel-result'; ok: boolean; contextId?: string; archived?: number; empty?: number; error?: string }
  // Conteúdo de um anexo p/ preview no chat (modal). error preenchido quando o
  // arquivo já foi varrido pelo TTL ou o path é inválido — o modal mostra o aviso.
  | { t: 'attachment'; path: string; name: string; dataB64?: string; error?: string }
  // prepend = resposta a um open-full com `before`: são as mensagens ANTERIORES às
  // que o cliente já tem, não um snapshot novo. O cliente concatena em vez de trocar.
  | { t: 'history'; sessionId: string; messages: Message[]; prepend?: boolean; tokens?: number; model?: string; full?: boolean; truncated?: boolean; todos?: ToolTodo[] }
  // The agent is about to restart for a self-update or Node upgrade; it comes back on its own.
  | { t: 'agent-restarting'; reason: 'update' }
  | { t: 'busy'; keys: string[]; startedAt?: Record<string, number> } // startedAt: turn start per key, so a reload keeps the real elapsed time
  // O JSONL da sessão mudou no disco (ex.: claude rodado direto no terminal).
  // Cliente com a sessão aberta re-puxa o histórico — sem F5.
  | { t: 'session-touched'; sessionId: string }
  // Eco da mensagem do usuário pra TODOS os clientes (não só quem enviou): sem
  // isto, uma 2ª aba/dispositivo vendo a mesma sessão só recebe a resposta e a
  // bolha do usuário só aparece no F5 (lendo o JSONL). `id` casa o id otimista do
  // remetente p/ dedup; os demais clientes anexam.
  | { t: 'user'; sessionKey: string; id: string; text: string; ts: number }
  // The prompt was typed into a live tmux pane instead of starting a relay run.
  // No 'started'/'done' will ever follow, so the client must drop its own
  // in-flight latch and go back to tailing the transcript (session-touched).
  | { t: 'pane-delivered'; sessionKey: string; msgId?: string }
  // Veredito da triagem de um prompt enviado com o turno ocupado. msgId casa a
  // bolha do usuário p/ anexar o selo; quick-answer chega à parte quando answer.
  | { t: 'triage'; sessionKey: string; msgId?: string; action: TriageAction; reason: string }
  | { t: 'tts-audio'; reqId: string; audio: string }
  | { t: 'tts-error'; reqId: string }
  | { t: 'stt-token-result'; reqId: string; token?: string }
  | { t: 'agent-build-result'; reqId: string; ok: boolean; text?: string; error?: string }
  | { t: 'quick-answer'; sessionKey: string; id: string; text: string; ts: number }
  // model = modelo PEDIDO no turno (alias/id); carimba a bolha na hora pra o label
  // não cair no seletor vivo e mudar retroativamente ao trocar de modelo. O 'done'
  // refina pro modelo EFETIVO (revela fallback silencioso, se houver).
  // startedAt: server clock, so the client's live bubble compares with the
  // transcript's timestamps instead of the browser's (possibly skewed) clock.
  | { t: 'started'; sessionKey: string; model?: string; startedAt?: number }
  | { t: 'replay'; sessionKey: string; text: string; thinking: string; tools: ToolCall[]; startedAt?: number; sessionId?: string; model?: string }
  | { t: 'system'; sessionKey: string; sessionId: string }
  | { t: 'slash-commands'; items: string[] }
  | { t: 'delta'; sessionKey: string; text: string }
  | { t: 'thinking'; sessionKey: string; text: string }
  | { t: 'tool'; sessionKey: string; tool: ToolCall }
  | { t: 'rate'; resetsAt: number; status: string }
  // `blockedUntil` = a conta recusou a leitura (429) e o servidor não vai tentar
  // de novo antes desse instante. Sem ele a barra em "—" parecia estar carregando.
  // `readAt` = quando o número foi lido da conta. Sem ele o cliente não distingue
  // uma leitura de agora de uma de uma hora atrás, e pinta as duas igual.
  // `nextReadAt` = quando o servidor volta a poder ler (429 ou orçamento da hora
  // esgotado). Sem ele um clique que não trouxe número novo parecia botão quebrado.
  | { t: 'plan-usage'; usage: PlanUsage | null; blockedUntil?: number | null; readAt?: number | null; nextReadAt?: number | null }
  | { t: 'grok-usage'; usage: PlanUsage | null; blockedUntil?: number | null; readAt?: number | null; nextReadAt?: number | null }
  | { t: 'harness-config'; config: HarnessConfig }
  | { t: 'harness-task'; task: HarnessTaskView }
  | { t: 'harness-event'; taskId: string; event: HarnessEvent }
  | { t: 'harness-tasks'; tasks: HarnessTaskView[] }
  | { t: 'marathon'; keys: string[] }
  | { t: 'usage'; sessionKey: string; tokens: number; turnTokens?: number; model?: string }
  // Agentes de fundo ativos da sessão (label + tempo + tokens ao vivo). Cheap/
  // droppable como o stats: só emitido em mudança e reconstruível no próximo tick.
  | { t: 'bgAgents'; sessionKey: string; agents: BgAgent[] }
  | { t: 'compact'; sessionKey: string; trigger?: string; preTokens?: number; kind?: 'wakeup' | 'pr' | 'bg-task'; label?: string }
  | { t: 'usage-stats'; stats: UsageStats }
  | { t: 'health'; health: AdminHealth }
  | { t: 'incidents'; summary: IncidentSummary }
  | { t: 'admin-op'; ok: boolean; message: string }
  | BoxPowerResult
  | { t: 'mcps'; state: McpsState }
  | { t: 'connections'; items: Connection[] }
  | { t: 'provider-probe'; result: ProbeResult }
  | { t: 'claude-import'; scan: ClaudeImportScan; hint?: string; result?: ClaudeImportResult }
  | { t: 'accounts'; accounts: AccountSummary[] }
  | { t: 'stats'; stats: SysStats }
  | ({ t: 'capacity' } & CapacityInfo)
  | { t: 'graphs'; items: GraphMeta[] }
  | { t: 'canvas-graph'; graph: CanvasGraph }
  | { t: 'planner-board'; tasks: PlannerTask[] }
  | { t: 'planner-prs'; states: PlannerPrStates }
  | { t: 'orchestrator-info'; info?: OrchestratorInfo }
  | { t: 'orchestrator-activity'; activity: OrchestratorActivity }
  | { t: 'canvas-term-stats'; stats: Record<string, TermStats> }
  | { t: 'canvas-ctx-stats'; stats: Record<string, Pick<TermStats, 'contextTokens' | 'model' | 'lastAt'>> }
  | { t: 'canvas-session-peek'; sessionId: string; peek: SessionPeek | null }
  // Sessions live right now — a `cockpit-cv-*` tmux shell, or (since the
  // cross-process liveness generalization) a turn running in the OTHER Deck
  // backend process — server/canvas/cv-liveness.ts, admin canvas clients only.
  // idleSessionIds: a cv-shell whose tmux pane AND process are BOTH alive but
  // NOT live (not busy, transcript gone stale) — Claude sitting at its
  // prompt waiting for Samuel, not "done". Optional: an older server that
  // hasn't redeployed this field yet just omits it, no client crash.
  | { t: 'cv-live'; sessionIds: string[]; idleSessionIds?: string[] }
  // Sessions with a turn live outside THIS backend process (the other Deck
  // process, or an interactive claude) — every client, not just the canvas.
  | { t: 'live-elsewhere'; sessionIds: string[] }
  // flowRuns: every card-target flow run still live right now (server/canvas/
  // flow-runs.ts) — a tab that (re)connects mid-run (F5, a second tab, opening
  // /canvas after the flow already fired) gets this on the SAME frame as the
  // board, so it doesn't have to have caught the one-shot canvas-flow-run
  // broadcast to know the card is running.
  | { t: 'canvas-board'; board: CanvasBoard; flowRuns: CanvasFlowRun[] }
  // Plain-language summary of one card became ready (server/mission-summary.ts);
  // patches just that card's `plain`, never the whole board.
  | { t: 'canvas-card-plain'; cardId: string; cardUpdatedAt: number; plain: CardPlain }
  // A flow just delivered its result to its target — the UI pulses that arrow
  // and patches just this flow's counters, never the whole board (which would
  // leak every card's prompt and every other flow's template to every socket).
  | { t: 'canvas-flow-fired'; flowId: string; at: number; fires: number }
  // A card-target flow just started a NEW session under `runKey` (`new-<uuid>`)
  // for `cardId` — mirrors what the client's own runCard return value does
  // (useCanvasRoute's pendingLaunch), so the kanban shows the card "rodando"
  // and can stop it even though the browser never issued this run itself.
  | { t: 'canvas-flow-run'; flowId: string; runKey: string; cardId: string }
  // A flow's delivery failed — ADMIN-ONLY (server/ws/canvas-clients.ts), never
  // the generic keyless `{t:'error'}`: that frame makes every tab's handler
  // call endHandoff() and, if a canvas-get is mid-flight, marks the canvas
  // stale — both unrelated side effects a background flow failure must not
  // trigger. One per failure STREAK (server/canvas/flows.ts), not one per
  // source turn close.
  | { t: 'canvas-flow-failed'; flowId: string; message: string }
  // Slim patch for a single card's status (e.g. the server auto-moving a card
  // to "review" on turn close, server/canvas/card-review.ts) — cheaper than
  // re-sending the whole board, and ADMIN-ONLY (server/ws/canvas-clients.ts,
  // same reasoning as canvas-flow-failed above): this can fire with no
  // browser attached at all (a cron turn closing), so it must never touch
  // the generic global broadcast() every socket receives.
  | { t: 'canvas-card-status'; cardId: string; status: CardStatus }
  // Same slim-patch reasoning as canvas-card-status, for the kanban's session
  // items: a drag/"marcar completo" in one tab used to reach a second
  // tab/phone only on the next sessions-triggered refresh (canvas review item
  // 12a) — up to minutes later. ADMIN-ONLY (server/ws/canvas-clients.ts),
  // never the global broadcast(). `-bulk` is the "completar antigos (N)"
  // batch move, one frame for the whole set instead of one per session.
  | { t: 'canvas-session-status'; sessionId: string; status: CardStatus; at: number }
  | { t: 'canvas-session-status-bulk'; sessionIds: string[]; status: CardStatus; at: number }
  // Server-initiated: the autopause loop stopped a running turn because its
  // area stayed over budget. Same emitCanvasMsg (server/ws/canvas-clients.ts)
  // as canvas-flow-failed — every canvas-open admin tab gets the toast, but
  // canvas data (a session's title) never reaches a non-admin/canvas-closed
  // socket.
  | { t: 'canvas-budget-paused'; area: AreaId; sessionId: string; sessionTitle: string; reason: string }
  // A Deck->DFL status push (server/canvas/dfl-status-sync.ts) exhausted its
  // retries. Same emitCanvasMsg pattern as canvas-flow-failed: the card's
  // `dfl.error`/`dfl.pending` (in the next canvas-board) is what drives the
  // persistent "sync pendente" badge; this is only the one-shot toast.
  | { t: 'canvas-dfl-sync-error'; cardId: string; message: string }
  | { t: 'canvas-area-usage'; usage: Partial<Record<AreaId, AreaUsage>> }
  | { t: 'graph-data'; id: string; graph: GraphData }
  | { t: 'graph-query-result'; id: string; question: string; answer: string; tokens: number; miss: boolean }
  | { t: 'graph-build-progress'; line: string }
  | { t: 'graph-build-done'; ok: boolean; id?: string; error?: string }
  | { t: 'bench-bundle'; buildId: string; js: string; css: string; ms: number }
  | { t: 'bench-error'; buildId: string; error: string }
  // `pending`: a cached snapshot painted at once; a fresh one follows on this socket.
  | { t: 'prs'; snapshot: PrsSnapshot; pending?: boolean }
  | { t: 'prs-diff'; url: string; diff: PrDiff | null; error?: string }
  | { t: 'prs-session'; session: SessionPrs }
  | { t: 'prs-detail'; url: string; detail: PrDetail | null; error?: string }
  | { t: 'prs-merge-result'; reqId: string; url: string; ok: boolean; message?: string }
  | { t: 'term-data'; termId: string; data: string }
  | { t: 'term-replay'; termId: string; data: string }
  | { t: 'term-exit'; termId: string }
  | { t: 'terms'; ids: string[] }
  // The CLI emitted its final `result` with nothing pending; `done` follows when the process closes.
  | { t: 'settled'; sessionKey: string }
  | { t: 'done'; sessionKey: string; sessionId: string; costUsd?: number; durationMs?: number; numTurns?: number; turnTokens?: number; inputTokens?: number; outputTokens?: number; endReason?: string; model?: string; stopped?: boolean }
  // Tópicos de continuação sugeridos pós-turno (chips selecionáveis, estilo ChatGPT).
  | { t: 'queue'; items: ParkedView[]; paused: boolean; releaseAt?: number }
  // O enfileiramento foi recusado: devolve o texto pro cliente restaurar o composer.
  | { t: 'queue-reject'; sessionKey: string; text: string; message: string }
  // Uma AÇÃO da fila foi recusada (furar a fila, rodar em paralelo). Separado do
  // 'error' porque aquele encerra o turno da sessão no cliente, e essas ações são
  // clicadas justamente COM um turno em voo — o aviso congelava a resposta viva.
  | { t: 'queue-error'; sessionKey: string; message: string }
  // Turno RECUSADO antes do spawn. Leva o texto de volta (o composer já
  // limpou) e o msgId da bolha otimista pra ela não ficar órfã esperando uma
  // resposta que nunca vem. Duas famílias de motivo:
  // - ctx-hard/quota-insufficient/cold-busy: gate de contexto (ws/ctx-guard.ts)
  //   — carrega ctxTokens/pctOfWindow, o custo que motivou a recusa.
  // - live-elsewhere: guarda de double-writer (dispatch.ts 'send') — a sessão
  //   já tem um `claude` interativo rodando no próprio pane de watch, OU (via
  //   canvas/cv-liveness.ts) um turno vivo num cv-shell ou no OUTRO processo
  //   do backend do Deck (index.ts vs agent.ts).
  // ctxTokens/pctOfWindow só fazem sentido pro primeiro grupo — opcionais.
  | {
      t: 'send-reject'; sessionKey: string;
      reason: 'ctx-hard' | 'quota-insufficient' | 'cold-busy' | 'live-elsewhere';
      text: string; msgId?: string; message: string; ctxTokens?: number; pctOfWindow?: number;
    }
  // O gate barrou por quota/cold-busy e o prompt foi pra fila estacionada: a bolha
  // otimista sai (o item aparece na fila) e o composer NÃO recebe o texto de volta.
  | { t: 'send-parked'; sessionKey: string; msgId?: string; message: string }
  // Resposta do 'canvas-card-fork': forkId é o id REAL da nova sessão (a mesma
  // chave que server/engine/claude.ts grava via --session-id) — o cliente pode
  // abrir o terminal e ligar o card nela na hora, sem esperar o próximo
  // rebuild do grafo.
  | { t: 'canvas-card-fork-ok'; cardId: string; parentSessionId: string; forkId: string }
  | { t: 'canvas-card-fork-reject'; cardId: string; parentSessionId: string; message: string }
  // O turno morreu e o servidor decidiu NÃO retomar sozinho. Sem isto o turno
  // sumia em silêncio (ou virava só mais uma bolha de erro sem saída): a UI mostra
  // o motivo e um botão que manda `resume-run`.
  | { t: 'resume-offer'; sessionKey: string; sessionId: string; reason: ResumeOfferReason; message: string }
  // denied: the frame type a permission check refused (absent on older boxes and relays).
  | { t: 'error'; sessionKey?: string; message: string; denied?: string };
