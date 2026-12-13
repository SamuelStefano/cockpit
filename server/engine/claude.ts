import { detachedGroup, killGroup, platformEnv } from '../platform';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFileSync, unlinkSync, readdirSync, statSync, renameSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClaudeEvent } from './events';
import { claudeBin, cliPath, managedPrefix } from './cli-path';
import { CONFIG } from '../config';
import { managedEnvSync, mcpServerDefsSync } from '../admin-ops';
import { makeRedactor, vaultEnvSync } from '../vault';
import type { Role } from '../auth';
import { isLongContextModel } from '../../shared/long-context';
import { ALL_MCPS } from '../../shared/mcp';
import { TEAM_MCP_NAME, TEAM_MCP_TOOLS } from '../../shared/team-messages';
import { plannerFile } from '../planner/store';
import { teamFile, teamLogFile, teamOutboxDir, teamPauseFile } from '../team-log';
import type { TeamProfile } from '../../shared/protocol';
import { projectSlug } from '../config';
import { restrictedTurn, ensureWorkspace, type RestrictedTurn } from './restricted-profile';
import { deckAgentContext, joinSystemPrompts } from '../deck-context';
import { withGithubCredentialHelper } from '../github-app';
import { agentCwdSync, agentCloneRootSync, ancestorClaudeMdExcludes } from '../agent-dir';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Gate do bypassPermissions (#94, DR-011). bypass só é permitido com TODAS as
// quatro condições — qualquer uma falsa cai no fluxo normal (safeMode). Pura e
// testável: recebe cfg explícito em vez de ler CONFIG. Defesa em profundidade —
// flag de servidor (opt-in do dono) + role admin + deploy local-confiável. O role
// agora chega de verdade por-conexão (seam da Fase 2, ver runs.ts); a flag de env
// é o opt-in do dono, e localOnly (DR-017 fato 2 — substitui host==='127.0.0.1')
// impede bypass num agente exposto sem auth real.
export function bypassAllowed(
  gate: { bypass?: boolean; role?: Role } | undefined,
  cfg: { allowBypass: boolean; localOnly: boolean },
): boolean {
  return !!gate?.bypass && gate.role === 'admin' && cfg.allowBypass === true && cfg.localOnly === true;
}

export interface RunOpts {
  prompt: string;
  resumeId?: string;
  mode?: string;               // pedido pela UI; passa por safeMode (nunca bypass)
  model?: string;              // alias opus/sonnet/haiku OU id concreto claude-* (validado)
  maxBudgetUsd?: number;       // teto de gasto por run (--max-budget-usd)
  bypass?: boolean;            // pedido explícito de bypass; só vale se bypassAllowed
  role?: Role;                 // role do ator (seam Fase 2); gate do bypass
  disallowedSkills?: string[]; // regras Skill(...) das skills NÃO-selecionadas (ver skillDenyRules)
  mcps?: string[];             // MCP servers a CARREGAR neste turno. Default = NENHUM (strict-mcp-config). Cada server adiciona ~5-20k tokens de tool defs por chamada; carregar só os escolhidos corta o overhead que inflava a quota (vs terminal).
  effort?: string;             // nível de pensamento (--effort low|medium|high|xhigh|max). Sem isto o CLI usa o default da conta (alto) → thinking tokens caros em pedido simples. Default do Deck = low.
  allowWorkflow?: boolean;
  appendSystemPrompt?: string; // Equipe bot identity (--append-system-prompt); never starts with '-' (built server-side)
  deckContext?: string;        // where the session runs (server/deck-context.ts); goes before the bot identity
  botId?: string;              // a Equipe bot's turn: loads the team MCP (team_list/team_send/team_tasks/team_handoff) as this bot
  teamHop?: number;            // chain depth of the message that started this turn; the MCP stamps hop+1
  forkId?: string;             // roda em cima do transcript do `resumeId` mas GRAVA neste id novo (--fork-session). Sem isto dois processos escreveriam o mesmo JSONL.
  profile?: TeamProfile;       // 'restricted' = profilePermissions() below decides tools, cwd, MCPs and mode
  cwd?: string;                // default CONFIG.workdir; a restricted profile's workspace still wins
  onEvent: (ev: ClaudeEvent) => void;
  // exit/signal são passados quando o erro veio do close do processo (não de um
  // spawn falho) — insumo do gate de OOM (D1, ws/mem-guard.ts looksLikeOomKill).
  onError: (msg: string, exit?: { code: number | null; signal?: NodeJS.Signals | null }) => void;
  onClose: () => void;
}

const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
const MODELS = new Set(['opus', 'sonnet', 'haiku']);
// id concreto do modelo (claude-opus-4-8). Ancorado, sem espaço e obrigado a começar
// com alfanumérico — é isso que impede o valor de virar uma flag no argv.
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/;
// Segunda barreira contra `[1m]` (a primeira é o filtro do seletor em ws/models.ts):
// o `model` chega do frame do cliente e um pin salvo em localStorage sobrevive ao
// deploy. Sem isto, a sessão que já estava pinada em opus-5[1m] continuava nela.
// Nota: `[` e `]` não passam no MODEL_ID_RE, então hoje isso só vale pros aliases
// que a Anthropic possa expor no futuro — a checagem é explícita pra não depender
// desse acidente do charset.
export function validModel(m: string): boolean {
  if (!CONFIG.allowLongContext && isLongContextModel(m)) return false;
  return MODELS.has(m) || MODEL_ID_RE.test(m);
}

export interface RunHandle {
  kill: () => void;
  pid?: number; // root of the turn's process tree, for per-session CPU on the canvas
  // Writes another user turn onto the SAME stream-json stdin (bg-wait
  // continuation) instead of spawning a second --resume process on the same
  // transcript — two processes writing one JSONL corrupt it (runs.ts routeSend's
  // bg-wait branch). Returns false when stdin is already closed/the process is
  // finishing — the caller falls back to a normal new run in that race.
  send: (text: string) => boolean;
  // The team MCP got its hop at spawn; a message written later can only raise it through this file.
  raiseHop?: (hop: number) => boolean;
}

// O teto do cliente é opcional e vem do frame: sem um teto do servidor, omitir o
// campo = run sem limite. Com teto do servidor, o do cliente só pode apertar.
export function effectiveBudget(requested: number | undefined, cap: number | undefined): number | undefined {
  const want = typeof requested === 'number' && Number.isFinite(requested) && requested > 0 ? requested : undefined;
  if (cap === undefined) return want;
  return want === undefined ? cap : Math.min(want, cap);
}

// Servidor MCP stdio = subprocesso arbitrário que o `claude` spawna. O admin-mcp-add
// já é admin-only por isso (dispatch), mas `msg.mcps` vem do cliente e resolve
// contra o ~/.claude.json cru — que qualquer papel com Write alcança. Sem este
// filtro o gate de admin era decorativo: student escrevia a definição e pedia o
// nome no turno seguinte. Não-admin só carrega servers remotos (url).
// O cliente não manda a lista expandida porque ela envelhece: um MCP adicionado
// depois entraria só no próximo reload da aba. Quem expande é o servidor, no
// startRun, contra o ~/.claude.json do momento.
//
// Resolve o sentinel numa lista concreta de nomes (já filtrada pelo role, igual ao
// pickMcpDefs). Tudo daqui pra frente — thread.params.mcps, tools.ts, sameParams —
// enxerga nomes reais, nunca o '*'.
export function resolveMcpSelection(names: string[] | undefined, role: Role | undefined): string[] | undefined {
  if (!names?.length || !names.includes(ALL_MCPS)) return names;
  const all = mcpServerDefsSync();
  return Object.keys(pickMcpDefs(all, Object.keys(all), role));
}

export function pickMcpDefs(all: Record<string, unknown>, names: string[], role: Role | undefined): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const name of names) {
    const def = all[name];
    if (!def || typeof def !== 'object') continue;
    if (role !== 'admin' && 'command' in def) continue;
    // A claude.ai connector acts as the box owner's account (Gmail, Drive...).
    if (role !== 'admin' && (def as { type?: unknown }).type === 'claudeai-proxy') continue;
    picked[name] = def;
  }
  return picked;
}

// AskUserQuestion só existe no `claude -p` quando há --permission-prompt-tool. O gate
// do CLI 2.1.274 é `isEnabled = !(naoInterativo && permissionPromptToolName vazio)`:
// sem a flag o CLI nem REGISTRA a tool (some do `tools` do init e do ToolSearch), o
// modelo não tem como emitir o tool_use e o card de escolha nunca nasce — por isso a
// pergunta sumiu do Deck mesmo com AskUserQuestion na allow-list. A flag também
// devolve EnterPlanMode/ExitPlanMode. Em modo que executa, o server por trás dela
// libera toda tool que não está na allow-list (Monitor, Agent, MCPs...): o dono pediu
// = é pra rodar. Em plan continua negando tudo. --disallowedTools segue precedendo.
export const PERMISSION_MCP_NAME = 'deck-permission';
export const PERMISSION_PROMPT_TOOL = `mcp__${PERMISSION_MCP_NAME}__prompt`;
export const PERMISSION_ALLOW_ALL_FLAG = '--allow-all';
export const PERMISSION_RESTRICTED_FLAG = '--restricted';

export function permissionMcpDef(allowAll = false, restricted = false): Record<string, unknown> {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'permission-mcp.mjs');
  const args = [script];
  if (restricted) args.push(PERMISSION_RESTRICTED_FLAG);
  else if (allowAll) args.push(PERMISSION_ALLOW_ALL_FLAG);
  return { type: 'stdio', command: process.execPath, args };
}

// Escreve SEMPRE, mesmo sem MCP escolhido: o server de permissão precisa existir no
// config pra flag apontar pra algo. `picked` nunca sobrescreve o nosso nome.
export function mcpConfigBody(picked: Record<string, unknown>, allowAll = false, team?: { botId: string; hop?: number; hopFile?: string }, restricted = false): string {
  const servers: Record<string, unknown> = { ...picked, [PERMISSION_MCP_NAME]: permissionMcpDef(allowAll, restricted) };
  if (team) servers[TEAM_MCP_NAME] = teamMcpDef(team.botId, team.hop ?? 0, team.hopFile);
  else delete servers[TEAM_MCP_NAME];
  return JSON.stringify({ mcpServers: servers });
}

// The claude child runs with minimalEnv, so the MCP it spawns never sees COCKPIT_*:
// every path goes in argv, resolved here where the env (and the tests') applies.
export function teamMcpDef(botId: string, hop: number, hopFile?: string): Record<string, unknown> {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'team-mcp.mjs');
  return {
    type: 'stdio',
    command: process.execPath,
    args: [script, '--bot', botId, '--hop', String(hop), '--team', teamFile(), '--outbox', teamOutboxDir(), '--log', teamLogFile(), '--pause', teamPauseFile(), '--planner', plannerFile(), ...(hopFile ? ['--hop-file', hopFile] : [])],
  };
}

// The one place a bot profile changes a turn: tools, paths, cwd, env, MCPs and mode.
// undefined = not restricted, the turn follows resolveMode as before.
// The transcript must still land in the Deck's projects dir when the cwd moves
// (history, `--resume` and the session list read it from there).
// A repo agent is used by people other than the operator: it must not see the
// operator's memory. Pinning the project dir would otherwise point auto-memory at
// the operator's own MEMORY.md, so it is switched off here.
export function agentDirEnv(home = process.env.HOME ?? ''): Record<string, string> {
  return { CLAUDE_CONFIG_DIR: join(home, '.claude'), CLAUDE_CODE_PROJECT_DIR_NAME: projectSlug(CONFIG.workdir), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
}

// Setting sources for a repo agent: the folder's own CLAUDE.md, .claude/settings
// and .claude/skills load; the operator's user source (user settings, hooks,
// skills, plugins) does not, and neither does any CLAUDE.md above the clone
// (~/.claude/CLAUDE.md included). Auth is not a setting source.
export function agentDirArgs(cloneRoot: string): string[] {
  return ['--setting-sources', 'project,local', '--settings', JSON.stringify({ claudeMdExcludes: ancestorClaudeMdExcludes(cloneRoot) })];
}

export function profilePermissions(o: Pick<RunOpts, 'profile' | 'botId' | 'mode'>): RestrictedTurn | { error: string } | undefined {
  if (o.profile !== 'restricted') return undefined;
  return restrictedTurn(o, projectSlug(CONFIG.workdir));
}

// Spawn do claude headless com hardening DR-004:
// - argv array, shell:false (sem command injection)
// - --permission-mode plan (NÃO bypass) na Fase 1
// - env mínimo (não vaza segredo do processo pai)
// - cwd isolado
// - detached pra matar a árvore no stop
//
// `prompt` continua no tipo (não usado no argv) porque BuildArgsOpts é literal
// direto de run() — tirar o campo do Pick obrigaria remover `prompt` de toda
// chamada de teste. O prompt de verdade vai por STDIN (ver run()), não argv:
// --input-format stream-json + --output-format stream-json + stdin ABERTO é o
// que mantém o processo vivo depois do `result` esperando por um background
// task pendente (Bash run_in_background, subagente). Com `-p <prompt>` E stdin
// ignorado (o comportamento velho), o CLI espera ~5s após o result, mata todo
// task pendente (`system/task_updated {status:"killed"}`) e sai — é por isso
// que "eu te aviso quando terminar" nunca chegava a acontecer no Deck. Root
// cause + comportamento verificados ao vivo com claude 2.1.281 (ver PR).
export type BuildArgsOpts = Pick<RunOpts, 'prompt' | 'resumeId' | 'mode' | 'model' | 'effort' | 'maxBudgetUsd' | 'bypass' | 'role' | 'disallowedSkills' | 'forkId' | 'allowWorkflow' | 'appendSystemPrompt' | 'deckContext' | 'botId' | 'profile'> & { agentRoot?: string };

export function buildArgs(opts: BuildArgsOpts, mcpConfigPath?: string): { args: string[] } | { error: string } {
  const { resumeId, mode, model, effort, maxBudgetUsd, bypass, role, disallowedSkills, forkId, allowWorkflow, appendSystemPrompt, deckContext, botId } = opts;
  const restricted = profilePermissions(opts);
  if (restricted && 'error' in restricted) return { error: restricted.error };
  const resolved = restricted ?? resolveMode(mode, { bypass, role });
  const { permissionMode } = resolved;
  const base = restricted ? restricted.allow : withWorkflowGrant(resolved, allowWorkflow);
  // A bot talks to its team in every mode and profile, plan and restricted included:
  // the tools only drop a file in the outbox, and the backend applies the brakes.
  const allow = botId && mcpConfigPath ? [...new Set([...base, ...TEAM_MCP_TOOLS])] : base;

  const args = [
    '-p',
    '--input-format', 'stream-json',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--permission-mode', permissionMode,
    // Default ZERO MCP: --strict-mcp-config ignora os MCPs do ~/.claude.json (8
    // servers = ~37k tokens de tool defs POR chamada). Só os escolhidos pela
    // sessão entram, via um --mcp-config filtrado (escrito em run()). Chat sem MCP
    // selecionado não paga esse overhead — era a maior diferença pro terminal.
    '--strict-mcp-config',
  ];
  if (restricted) args.push(...restricted.args);
  else if (opts.agentRoot) args.push(...agentDirArgs(opts.agentRoot));
  if (mcpConfigPath) args.push('--mcp-config', mcpConfigPath, '--permission-prompt-tool', PERMISSION_PROMPT_TOOL);
  if (model && validModel(model)) args.push('--model', model);
  // Nível de pensamento. Sem a flag o CLI usa o default da conta (alto) e queima
  // thinking tokens até em pedido simples — passar explícito (default low na UI) corta.
  if (effort && EFFORTS.has(effort)) args.push('--effort', effort);
  if (CONFIG.fallbackModel && validModel(CONFIG.fallbackModel) && CONFIG.fallbackModel !== model) {
    args.push('--fallback-model', CONFIG.fallbackModel);
  }
  const budget = effectiveBudget(maxBudgetUsd, CONFIG.maxBudgetUsd);
  if (budget !== undefined) args.push('--max-budget-usd', String(budget));
  // Ordem determinística: a seleção de skills/tools da UI chega em ordem variável
  // entre turnos, e qualquer mudança na flag busta o prefixo cacheado da Anthropic
  // — o turno inteiro volta a ser cobrado como cache write.
  if (allow.length) args.push('--allowedTools', [...allow].sort().join(' '));
  // Kill-switch de tools (config) + skills não-selecionadas (por-prompt) entram no
  // MESMO --disallowedTools (uma flag só; rules space-separated).
  const deny = [...new Set([...(restricted?.deny ?? []), ...CONFIG.disallowedTools, ...(disallowedSkills ?? [])])].sort();
  if (deny.length) args.push('--disallowedTools', deny.join(' '));
  // Passed on resume too: the CLI's system-prompt snapshot keeps the first launch's
  // text verbatim, so a resumed thread never sees it twice or a different version.
  const system = joinSystemPrompts(deckContext, appendSystemPrompt);
  if (system) args.push('--append-system-prompt', system);
  if (resumeId) {
    if (!UUID_RE.test(resumeId)) return { error: 'sessionId inválido' };
    args.push('--resume', resumeId);
    // Fork: lê o transcript do resumeId mas grava num id NOVO e conhecido de
    // antemão. Sem o --session-id o CLI sorteia o id e o Deck não teria como
    // amarrar o stream ao chat que vai nascer.
    if (forkId) {
      if (!UUID_RE.test(forkId)) return { error: 'sessionId inválido' };
      args.push('--fork-session', '--session-id', forkId);
    }
  }
  return { args };
}

// One line of the --input-format stream-json protocol: a user turn. Used both
// for the opening prompt (in place of the old `-p <prompt>` argv) and for a
// follow-up message written onto a still-open stdin (RunHandle.send).
export function encodeUserLine(text: string): string {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`;
}

// Pure decision: keep stdin open (process stays alive, waiting for the CLI's
// own auto-continuation) or close it (process exits, same as the old
// argv-prompt behavior) — evaluated once per `result` event, against the
// background-task list as it stood at that exact point in the stream. The
// CLI's own sequence (verified live) is: result(pending>0) -> ... ->
// background_tasks_changed(tasks:[]) -> task_notification -> a NEW
// system/init+assistant+result. Closing only on an EMPTY list at a `result`
// means we never close mid-notification, and we do close once the
// notification's own result reports nothing left pending.
export function shouldCloseStdin(sawResult: boolean, pendingBackgroundTasks: number): boolean {
  return sawResult && pendingBackgroundTasks <= 0;
}

export function run(opts: RunOpts): RunHandle {
  const { prompt, resumeId, mode, model, effort, maxBudgetUsd, bypass, role, disallowedSkills, forkId, allowWorkflow, appendSystemPrompt, botId, teamHop, profile, onEvent, onError, onClose } = opts;
  const restricted = profilePermissions(opts);
  const fail = (msg: string): RunHandle => { onError(msg); onClose(); return { kill: () => {}, send: () => false }; };
  if (restricted && 'error' in restricted) return fail(restricted.error);
  if (restricted && !ensureWorkspace(restricted.cwd)) return fail('perfil travado: não deu pra criar o workspace do bot');
  // A repo-backed bot starts in its synced folder, so its CLAUDE.md and skills load.
  const agentDir = restricted ? undefined : agentCwdSync(botId);

  // MCP por sessão: escreve um config TEMPORÁRIO só com os servers escolhidos
  // (definições completas lidas do ~/.claude.json). Sem seleção → sem arquivo →
  // --strict-mcp-config sozinho = zero MCP. mode 600 (pode ter token nos headers).
  let mcpConfigPath: string | undefined;
  let hopFile: string | undefined;
  let highestHop = teamHop ?? 0;
  {
    // A restricted turn never loads the session's MCPs (nor the '*' sentinel): a
    // remote MCP is a tool surface the workspace rules do not cover.
    const picked = !restricted && opts.mcps?.length ? pickMcpDefs(mcpServerDefsSync(), opts.mcps, role) : {};
    mcpConfigPath = join(tmpdir(), `deck-mcp-${randomBytes(6).toString('hex')}.json`);
    const allowAll = !restricted && resolveMode(mode, { bypass, role }).permissionMode !== 'plan';
    try { writeFileSync(mcpConfigPath, mcpConfigBody(picked, allowAll, botId ? { botId, hop: teamHop, hopFile: (hopFile = `${mcpConfigPath}.hop`) } : undefined, !!restricted), { mode: 0o600 }); }
    catch { mcpConfigPath = undefined; }
  }
  const cleanupMcp = () => { if (hopFile) { try { unlinkSync(hopFile); } catch { /* never raised */ } } if (mcpConfigPath) { try { unlinkSync(mcpConfigPath); } catch { /* já removido */ } mcpConfigPath = undefined; } };

  const built = buildArgs({
    prompt, resumeId, mode, model, effort, maxBudgetUsd, bypass, role, disallowedSkills, forkId, allowWorkflow, appendSystemPrompt, botId, profile,
    agentRoot: agentDir ? agentCloneRootSync(botId) ?? agentDir : undefined,
    deckContext: restricted ? undefined : deckAgentContext({ bot: !!botId, repoAgent: !!agentDir }),
  }, mcpConfigPath);
  if ('error' in built) {
    cleanupMcp();
    onError(built.error);
    onClose();
    return { kill: () => {}, send: () => false };
  }

  const vaultEnv = role === 'admin' && !restricted ? vaultEnvSync('claude') : {};
  const redact = makeRedactor(vaultEnv);
  let child: ChildProcess;
  // A synchronous spawn failure (EAGAIN on fork) is caught by the caller, so the
  // close handler below never runs: drop the config here or it sits in /tmp, with
  // tokens in it, until the next sweep.
  try {
    child = spawn(claudeBin(), built.args, {
      cwd: restricted?.cwd ?? agentDir ?? opts.cwd ?? CONFIG.workdir,
      env: { ...vaultEnv, ...minimalEnv(), ...restricted?.env, ...(agentDir ? agentDirEnv() : {}) },
      shell: false,
      detached: detachedGroup,
      windowsHide: true,
      // stdin agora é um PIPE aberto, não 'ignore': o prompt vai por stdin (uma
      // linha NDJSON, ver encodeUserLine) e o pipe FICA aberto depois do `result`
      // pra o processo poder continuar sozinho quando um background task
      // (Bash run_in_background, subagente) termina — ver shouldCloseStdin.
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e) {
    cleanupMcp();
    throw e;
  }
  child.stdin!.on('error', () => {}); // EPIPE esperado quando o kill() já matou o processo
  let stdinOpen = true;
  child.stdin!.write(encodeUserLine(prompt));

  // O `claude` emite um evento `result` ao terminar de forma graciosa — inclusive
  // nos cortes esperados (budget/max-turns), que ele reporta como subtype no
  // result E DEPOIS sai com code≠0. Sem registrar que o result já veio, o close
  // handler trataria esse exit como crash e pintaria "claude saiu (1)" por cima
  // do banner correto de "teto atingido / Continuar". Visto o result, o exit não
  // é mais um crash a reportar.
  let sawResult = false;
  // Lista de background tasks pendentes AGORA, conforme o último
  // `system/background_tasks_changed` — é o que decide, a cada `result`, se o
  // stdin fecha (processo sai, igual ao comportamento antigo) ou fica aberto
  // esperando a notificação (ver shouldCloseStdin).
  let pendingBg = 0;
  // Erro nos pipes é ESPERADO no caminho normal: o kill() manda SIGKILL no grupo com
  // a leitura em voo, e o pipe morre embaixo (EPIPE/ECONNRESET). Sem handler isso vira
  // uncaughtException e o backstop do index.ts derruba o backend INTEIRO — todos os
  // chats, por causa de um stop. Tratar só o stream não basta: o readline REEMITE o
  // erro do input na própria Interface, e 'error' sem listener volta a ser throw.
  // Nada a reportar: o close handler abaixo já decide o que o usuário vê.
  const rl = createInterface({ input: child.stdout! });
  rl.on('error', () => {});
  child.stdout!.on('error', () => {});
  rl.on('line', (line) => {
    const s = redact(line.trim());
    if (!s) return;
    try {
      const ev = JSON.parse(s) as ClaudeEvent;
      if (ev.type === 'system' && (ev as { subtype?: string }).subtype === 'background_tasks_changed') {
        const tasks = (ev as { tasks?: unknown }).tasks;
        pendingBg = Array.isArray(tasks) ? tasks.length : 0;
      }
      if (ev.type === 'result') {
        sawResult = true;
        if (stdinOpen && shouldCloseStdin(sawResult, pendingBg)) {
          stdinOpen = false;
          try { child.stdin!.end(); } catch { /* já fechado */ }
        }
      }
      onEvent(ev);
    } catch {
      // linha não-JSON (ruído) — ignora
    }
  });

  // O `slice(0,2000)` era por-chunk, não cumulativo: um run pendurado cuspindo
  // stderr a noite toda crescia o buffer sem teto. Mantém só a cauda (8KB) — é o
  // que o erro de close usa (slice(-300)); o resto não serve pra nada.
  const STDERR_CAP = 8192;
  let stderr = '';
  child.stderr!.on('error', () => {});
  child.stderr!.on('data', (d) => {
    stderr += String(d);
    if (stderr.length > STDERR_CAP) stderr = stderr.slice(-STDERR_CAP);
  });

  // Spawn falho (ex: `claude` fora do PATH) emite 'error' mas pode NÃO emitir
  // 'close' — sem isto o thread nunca limpa e o cliente trava no spinner.
  let closed = false;
  let killed = false;
  let killTimer: NodeJS.Timeout | undefined;
  const finish = () => {
    if (closed) return;
    closed = true;
    if (killTimer) { clearTimeout(killTimer); killTimer = undefined; }
    cleanupMcp();
    onClose();
  };
  child.on('error', (err) => { onError(sanitize(err.message)); finish(); });
  child.on('close', (code, signal) => {
    if (shouldReportExit(killed, code, sawResult)) {
      const tail = redact(stderr.trim()).slice(-300);
      const hint = explainExit(code, tail);
      onError(sanitize(hint ? `claude saiu (${code}): ${hint}` : tail ? `claude saiu (${code}): ${tail}` : `claude saiu (${code})`), { code, signal });
    }
    finish();
  });

  return {
    pid: child.pid,
    // Escreve mais uma linha de usuário no MESMO stdin — é como uma mensagem nova
    // chega numa sessão em bg-wait sem abrir um segundo `--resume` no mesmo
    // transcript (runs.ts routeSend). false = stdin já fechado (corrida com o
    // fechamento natural do processo); o chamador cai pro caminho normal.
    send: (text: string) => {
      if (!stdinOpen || closed) return false;
      try { child.stdin!.write(encodeUserLine(text)); return true; }
      catch { return false; }
    },
    raiseHop: (hop: number) => {
      if (!hopFile || hop <= highestHop) return true;
      const tmp = `${hopFile}.tmp`;
      try {
        writeFileSync(tmp, String(hop), { mode: 0o600 });
        renameSync(tmp, hopFile);
      } catch (e) {
        console.error('[team-hop] write failed:', (e as Error).message);
        try { unlinkSync(tmp); } catch { /* never written */ }
        return false;
      }
      highestHop = hop;
      return true;
    },
    kill: () => {
      killed = true;
      stdinOpen = false;
      const signal = (sig: NodeJS.Signals) => {
        killGroup(child, sig);
      };
      // Varre a ÁRVORE de descendentes AGORA, antes do SIGTERM — não só na escalada.
      // Um tool que chamou setsid (Bash longo, subagente claude -p, MCP stdio) está
      // em grupo próprio e escapa do process.kill(-pid). Se esperássemos os 4s, o
      // SIGTERM abaixo já teria matado o claude e o tool seria REPARENTADO pro init
      // (ppid=1) — o killTree por-ppid não o acharia mais e ele viraria órfão eterno
      // queimando token/CPU. É o "stop não para na hora" que voltava após todo fix:
      // o claude some mas o subagente/Bash segue vivo. Reapar com o claude ainda vivo
      // (ppid intacto) é a única janela em que a árvore é alcançável.
      if (child.pid) killTree(child.pid);
      signal('SIGTERM');
      // Escalada final pro PRÓPRIO claude: se ele ignorar o SIGTERM, SIGKILL no grupo
      // + nova varredura da árvore (pega tool spawnado entre o reap acima e agora).
      // O timer morre no 'close' (finish), evitando matar PID reciclado.
      if (!killTimer) killTimer = setTimeout(() => { signal('SIGKILL'); if (child.pid) killTree(child.pid); }, 4000);
    },
  };
}

// Mata recursivamente a árvore de descendentes de um pid (por ppid via pgrep).
// Best-effort/síncrono: caminho raro (escalada de stop); falhas são ignoradas.
function killTree(pid: number): void {
  let kids: number[] = [];
  try {
    kids = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8', timeout: 2000 })
      .split('\n').map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isInteger(n) && n > 0);
  } catch { /* sem filhos ou pgrep ausente */ }
  for (const k of kids) {
    killTree(k);
    try { process.kill(k, 'SIGKILL'); } catch { /* já morto */ }
  }
}

// Mapeia o modo da UI → permission-mode do CLI + allow-list. 'bypassPermissions'
// (RCE root via sudo NOPASSWD) SÓ é alcançável via o gate explícito bypassAllowed
// (#94, DR-011): pedido explícito + role admin + flag de servidor + loopback.
// Sem gate (chamada de 1 arg) o comportamento é idêntico ao da Fase 1 — qualquer
// valor de mode desconhecido cai no default. auto = edita sem shell; acceptEdits
// = edita E roda. plan = nada executa, sem allow-list.
export function resolveMode(
  mode: string | undefined,
  gate?: { bypass?: boolean; role?: Role },
): { permissionMode: string; allow: string[] } {
  if (bypassAllowed(gate, CONFIG)) {
    return { permissionMode: 'bypassPermissions', allow: CONFIG.allowedTools };
  }
  switch (mode) {
    case 'auto':
      return { permissionMode: 'default', allow: CONFIG.allowedToolsAuto };
    case 'acceptEdits':
      return { permissionMode: 'acceptEdits', allow: CONFIG.allowedTools };
    case 'plan':
      return { permissionMode: 'plan', allow: [] };
    default:
      return {
        permissionMode: CONFIG.permissionMode,
        allow: CONFIG.permissionMode === 'acceptEdits' ? CONFIG.allowedTools : [],
      };
  }
}

// Workflow.checkPermissions always answers `ask`, and `claude -p` has no prompt to
// show, so the call is denied with "Review dynamic workflow before running". The
// user approves in the Deck card and the next turn carries a whole-tool allow rule.
export function withWorkflowGrant(r: { permissionMode: string; allow: string[] }, allowWorkflow?: boolean): string[] {
  if (!allowWorkflow || r.permissionMode === 'plan' || r.allow.includes('Workflow')) return r.allow;
  return [...r.allow, 'Workflow'];
}

// env curto: PATH + HOME + idioma + tokens GERENCIADOS pelo admin (#162). Nada de
// SUPABASE_*/Infisical herdados do processo — só o que o dono colocou de propósito
// via painel admin (~/.deck-agent/env.json) entra, pro agente usar nas tools.
// ANTHROPIC_API_KEY é zerado por último (vazio, não ausente): o CLI tem que usar o
// OAuth da assinatura, e uma chave solta no env gerenciado venceria o OAuth — todo
// turno sairia cobrado por token sem ninguém pedir.
// PATH e HOME vêm DEPOIS do env gerenciado: setEnv aceita qualquer nome válido de
// variável (PATH inclusive), e um PATH gerenciado na frente de cliPath() trocaria
// qual binário `claude` roda.
export function minimalEnv(): NodeJS.ProcessEnv {
  return withGithubCredentialHelper({
    ...platformEnv(),
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    TERM: 'dumb',
    ...managedEnvSync(),
    PATH: cliPath(),
    // The CLI's own auto-updater installs with `npm i -g`: pinned here it updates
    // the binary we spawn instead of creating a second install next to node.
    NPM_CONFIG_PREFIX: managedPrefix(),
    HOME: process.env.HOME,
    ANTHROPIC_API_KEY: '',
  });
}

// Varre temp-configs de MCP órfãos (deck-mcp-*.json) que sobraram de um crash do
// servidor ENTRE o write e o cleanup do run. Eles têm 0600 e podem conter token nos
// headers — não devem acumular no /tmp. Chamado no boot + no sweep periódico; no
// boot não há run vivo, e no periódico os vivos já foram lidos pelo claude no spawn
// (o --mcp-config é lido uma vez), então apagar é seguro.
// Only files older than MCP_CONFIG_GRACE_MS: a run spawned a moment ago may not
// have read its --mcp-config yet, and deleting it would start that turn with no
// MCP servers and no permission tool.
export const MCP_CONFIG_GRACE_MS = 5 * 60_000;

export function sweepMcpConfigs(dir = tmpdir(), now = Date.now()): void {
  try {
    for (const f of readdirSync(dir)) {
      if (!/^deck-mcp-[0-9a-f]+\.json$/.test(f)) continue;
      const full = join(dir, f);
      try { if (now - statSync(full).mtimeMs >= MCP_CONFIG_GRACE_MS) unlinkSync(full); } catch { /* em uso/sumiu */ }
    }
  } catch { /* tmp ilegível */ }
}

// nunca vazar caminho de segredo/stack cru pro cliente
export function sanitize(msg: string): string {
  return msg.replace(/\/home\/[^\s]+/g, '<path>').slice(0, 300);
}

// Saída não-zero do `claude` vira erro visível — antes, sem stderr, um crash
// silencioso parecia "done" com sucesso (madrugada inteira sem saber). Mas há dois
// encerramentos não-zero que NÃO são crash:
//  1. stop do usuário: o `claude` instala handler de SIGTERM e sai com code=143
//     (128+15) — não code=null como um kill cru. O guard `killed` cobre
//     143/137/qualquer code do nosso próprio kill.
//  2. corte gracioso (budget/max-turns): o `claude` emite o evento `result` com o
//     subtype E DEPOIS sai com code=1. O guard `sawResult` impede que esse exit
//     vire "claude saiu (1)" por cima do banner "teto atingido / Continuar".
// Só reporta quando NÃO matamos e o `claude` NÃO reportou um result próprio.
export function shouldReportExit(killed: boolean, code: number | null, sawResult = false): boolean {
  return !killed && !sawResult && code != null && code !== 0;
}

// O perfil travado passa --restricted (e --tools) ao `claude` (restricted-profile.ts).
// Um claude antigo não conhece essas flags e o commander sai com
// "error: unknown option '--restricted'" — cru, o dono não sabe o que fazer. Traduz
// pra ação. O bot no perfil travado é o PADRÃO, então o primeiro bot de um fellow
// com claude desatualizado cai exatamente aqui.
export function explainExit(code: number | null, tail: string): string | null {
  const m = /unknown option '(--restricted|--tools)'/.exec(tail);
  if (!m) return null;
  return `o claude desta máquina é antigo demais pro perfil travado (não conhece ${m[1]}). Atualize o claude e reinicie o deck-agent.`;
}
