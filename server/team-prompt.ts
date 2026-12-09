import type { BotPermissions, Memory, TeamBot } from '../shared/protocol';
import { buildMemoryBlock } from '../shared/memory';
import { toolsDeniedBy } from '../shared/bot-access';
import { resolveSkillDeny } from './skills';
import { departmentById } from '../shared/departments';
import { botIdFromKey } from '../shared/team';
import type { Role } from './auth';
import { botWorkspace } from './engine/restricted-profile';
import { handoffPromptBlock } from './team-rotate';

const MAX_IDENTITY_BYTES = 16 * 1024;

const shellName = (name: string) => (/\s/.test(name) ? JSON.stringify(name) : name);

const EXECUTOR_RULE = (name: string) => `Trabalho pesado (suíte de testes, build, e2e, render) nunca roda nesta máquina. Rode no executor: \`deckctl heavy run <repo> <branch> --as ${shellName(name)} --wait -- <comando>\`. Se o executor estiver desligado, o job espera na fila: avise o humano em vez de rodar localmente.`;

const BLOCKER_RULE = (name: string) => `Travou esperando o humano: \`deckctl blocker add "<o que ele precisa fazer>" --owner ${shellName(name)}\` (curto, sem segredos); resolvido: \`deckctl blocker done <id>\`.`;

const PC_RULE = 'Nunca faça ssh no PC da pessoa na mão; trabalho pesado lá só via `deckctl heavy run`.';

// The Deck only serves a bot's files from its own workspace, and a `full` bot may
// run somewhere else: "save in your working directory" left its images unreadable.
function imageRule(bot: TeamBot): string {
  const ws = bot.profile === 'full' ? botWorkspace(bot.id) : undefined;
  const where = ws ? `na pasta ${ws} (crie se faltar; é a única que o chat e a aba Arquivos leem)` : 'no seu diretório de trabalho';
  return `Para mostrar uma imagem (mockup, gráfico, print), salve o arquivo ${where} e cite com caminho relativo a ela: ![legenda](nome.png).`;
}

function rosterLine(b: TeamBot, byId: Map<string, TeamBot>, team: TeamBot[]): string {
  const parts = [`- ${b.name}${b.primary ? ' (principal)' : ''}${b.label ? ` — ${b.label}` : ''}`];
  const dept = departmentById(b.department);
  if (dept) parts.push(`setor ${dept.name}`);
  const boss = b.parentId ? byId.get(b.parentId) : undefined;
  if (boss) parts.push(`responde a ${boss.name}`);
  const reports = team.filter((x) => x.parentId === b.id).map((x) => x.name);
  if (reports.length) parts.push(`chefe de ${reports.join(', ')}`);
  return parts.join('; ');
}

// Identity goes through --append-system-prompt on every turn of the bot instead of
// being pasted into the first prompt: it stays out of the visible thread, and a
// session without a recorded snapshot (older CLI, or one compacted since) still
// gets it. The CLI's default --system-prompt-snapshot records the first launch's
// text, so an instructions edit reaches an existing thread only after a compact.
export function buildBotIdentity(bot: TeamBot, team: TeamBot[], memories?: Memory[], executorOn = false): string {
  const byId = new Map(team.map((b) => [b.id, b]));
  const lines = [
    `Você é ${bot.name}${bot.label ? `, ${bot.label}` : ''}, um bot da equipe do Deck. Fale sempre como ${bot.name}.`,
    'Responda em prosa curta, números na frente: o que aconteceu, o que você decidiu, o que falta.',
    'Quando precisar de uma decisão do humano, explique o contexto em prosa antes e então use AskUserQuestion com uma pergunta e 2 a 4 opções curtas e mutuamente exclusivas. Marque a recomendada com "(Recomendada)" no fim do rótulo. Se houver um mockup ou print, passe o caminho dele em `image` na pergunta; se for segurar a rodada sem resposta, passe o horário em `deadline` (ex.: "10:30").',
    imageRule(bot),
  ];
  const dept = departmentById(bot.department);
  if (dept) lines.splice(1, 0, `Seu setor: ${dept.name}.`);
  if (bot.instructions.trim()) lines.push('', 'Suas instruções:', bot.instructions.trim());
  if (team.length > 1) {
    lines.push('', 'A equipe (a hierarquia é combinada, não imposta pelo sistema):');
    for (const b of team) lines.push(rosterLine(b, byId, team));
    lines.push('', 'Tarefas: as que você é dona aparecem em `team_tasks`. Quando o trabalho de uma delas deixa a sua área, passe-a com `team_handoff`, preenchendo os quatro campos (feito, falta, por que troca de mão, ponto da troca) junto com quem vai receber; ele vira o dono e você segue como consultor.');
  }
  if (bot.profile === 'full') lines.push('', BLOCKER_RULE(bot.name), PC_RULE);
  if (executorOn && bot.profile === 'full') lines.push('', EXECUTOR_RULE(bot.name));
  const text = lines.join('\n');
  const bytes = new TextEncoder().encode(text);
  const base = bytes.length <= MAX_IDENTITY_BYTES ? text : new TextDecoder().decode(bytes.slice(0, MAX_IDENTITY_BYTES));
  const memory = buildMemoryBlock(memories, bot.id);
  return memory ? `${base}\n\n${memory}` : base;
}

// A turn belongs to a bot when its key names the bot (first turn / server turns)
// or when it resumes the session the bot is bound to — so a message typed into
// the bot's session from the normal chat still speaks as the bot.
export function findTurnBot(team: TeamBot[], sessionKey: string, sessionId?: string): TeamBot | undefined {
  const id = botIdFromKey(sessionKey);
  if (id) return team.find((b) => b.id === id);
  if (sessionId) return team.find((b) => b.sessionId === sessionId) ?? team.find((b) => b.previousSessionIds?.includes(sessionId))
    ?? team.find((b) => b.extraSessionIds?.includes(sessionId));
  return undefined;
}

export interface BotTurn {
  botId: string;
  resumeId?: string;
  appendSystemPrompt: string;
  model?: string;
  mode?: TeamBot['mode'];
  effort?: TeamBot['effort'];
  profile: TeamBot['profile'];
  side?: boolean;
  skills?: string[];
  permissions?: BotPermissions;
}

// Deny rules a bot adds to its turn: tools switched off by its permissions plus
// every skill outside its list. Empty for a bot with neither field.
export async function botDenyRules(turn: Pick<BotTurn, 'skills' | 'permissions'> | undefined): Promise<string[]> {
  if (!turn) return [];
  return [...(turn.permissions ? toolsDeniedBy(turn.permissions) : []), ...(await resolveSkillDeny(turn.skills))];
}

// What a bot imposes on a turn. The bound session wins over the frame's sessionId:
// a tab still holding a draft key must land in the bot's one thread, not open a new one.
// A turn driven by anyone but admin is always restricted, whatever team.json says:
// a non-admin account can reach that file through other means, the profile it
// stored there must not be what unlocks Bash.
export function botTurnFor(team: TeamBot[], sessionKey: string, sessionId: string | undefined, role: Role | undefined, memories?: Memory[], executorOn = false, fresh = false): BotTurn | undefined {
  const turn = botTurnParams(team, sessionKey, sessionId, memories, executorOn, fresh);
  if (!turn || role === 'admin') return turn;
  return { ...turn, profile: 'restricted', ...(turn.permissions ? { permissions: { ...turn.permissions, write: false } } : {}) };
}

export function botTurnParams(team: TeamBot[], sessionKey: string, sessionId?: string, memories?: Memory[], executorOn = false, fresh = false): BotTurn | undefined {
  const bot = findTurnBot(team, sessionKey, sessionId);
  if (!bot) return undefined;
  // After `team rotate` the bot has no bound session: a stale id from a tab must not
  // resume the old thread, and the first turn carries the bot's handoff.
  const rotated = !!bot.rotatedAt && !bot.sessionId;
  // A parallel conversation: a brand-new one (`fresh`) or one already recorded as extra.
  const side = (fresh && !!bot.sessionId) || (!!sessionId && !!bot.extraSessionIds?.includes(sessionId));
  if (side) return { ...turnBase(bot), resumeId: fresh ? undefined : sessionId, appendSystemPrompt: buildBotIdentity(bot, team, memories, executorOn), side: true };
  return {
    ...turnBase(bot),
    resumeId: rotated ? undefined : bot.sessionId ?? (sessionId && bot.previousSessionIds?.includes(sessionId) ? undefined : sessionId),
    appendSystemPrompt: buildBotIdentity(bot, team, memories, executorOn) + (rotated ? handoffPromptBlock(bot.id) : ''),
  };
}

function turnBase(bot: TeamBot): Omit<BotTurn, 'resumeId' | 'appendSystemPrompt'> {
  return {
    botId: bot.id,
    profile: bot.profile === 'full' ? 'full' : 'restricted',
    ...(bot.model ? { model: bot.model } : {}),
    ...(bot.mode ? { mode: bot.mode } : {}),
    ...(bot.effort ? { effort: bot.effort } : {}),
    ...(bot.skills ? { skills: bot.skills } : {}),
    ...(bot.permissions ? { permissions: bot.permissions } : {}),
  };
}
