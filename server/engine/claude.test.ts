import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { readdirSync, rmSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { homedir } from 'node:os';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

let managed: Record<string, string> = {};
let mcpDefs: Record<string, unknown> = {};
const agentDir = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('../agent-dir', async (orig) => ({ ...(await orig<typeof import('../agent-dir')>()), agentCwdSync: () => agentDir.value, agentCloneRootSync: () => (agentDir.value ? '/tmp/bots/abcd1/source' : undefined) }));
vi.mock('../admin-ops', () => ({ managedEnvSync: () => managed, mcpServerDefsSync: () => mcpDefs }));

// run() writes its MCP config under tmpdir(); keep the ones these tests create out of the real /tmp.
const tmp = vi.hoisted(() => ({ dir: '' }));
vi.mock('node:os', async (orig) => {
  const os = await orig<typeof import('node:os')>();
  const { mkdtempSync } = await import('node:fs');
  tmp.dir = mkdtempSync(`${os.tmpdir()}/deck-claude-test-`);
  return { ...os, tmpdir: () => tmp.dir };
});

// `claude` é um binário REAL na máquina do Samuel: sem este mock os testes de run()
// subiriam um turno de verdade e queimariam token.
const spawned = vi.hoisted(() => ({ child: null as FakeChild | null, throws: null as Error | null, last: null as { args: string[]; opts: { cwd?: string; env?: Record<string, string | undefined> } } | null }));
vi.mock('node:child_process', () => ({
  spawn: (_cmd: string, args: string[], opts: { cwd?: string; env?: Record<string, string | undefined> }) => {
    spawned.last = { args, opts };
    if (spawned.throws) throw spawned.throws;
    return spawned.child;
  },
  execFileSync: () => '',
}));

class FakeChild extends EventEmitter {
  pid = 7331;
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill = vi.fn();
}

import { TEAM_MCP_NAME, TEAM_MCP_TOOLS } from '../../shared/team-messages';
import { sanitize, resolveMode, buildArgs, bypassAllowed, shouldReportExit, minimalEnv, run, effectiveBudget, pickMcpDefs, resolveMcpSelection, validModel, withWorkflowGrant, mcpConfigBody, encodeUserLine, shouldCloseStdin, PERMISSION_MCP_NAME, PERMISSION_PROMPT_TOOL, sweepMcpConfigs, MCP_CONFIG_GRACE_MS, profilePermissions, explainExit } from './claude';
import { ALL_MCPS } from '../../shared/mcp';
import { CONFIG, projectSlug } from '../config';

beforeEach(() => { managed = {}; });

function argsOf(o: Parameters<typeof buildArgs>[0]): string[] {
  const r = buildArgs(o);
  if ('error' in r) throw new Error(r.error);
  return r.args;
}
function valAfter(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
}

describe('buildArgs MCP', () => {
  it('sempre passa --strict-mcp-config (default = nenhum MCP, corta ~37k tokens/chamada)', () => {
    const args = argsOf({ prompt: 'oi' });
    expect(args).toContain('--strict-mcp-config');
    expect(args).not.toContain('--mcp-config');
  });
  it('inclui --mcp-config <path> quando há MCP escolhido pra sessão', () => {
    const r = buildArgs({ prompt: 'oi' }, '/tmp/deck-mcp-abc.json');
    if ('error' in r) throw new Error(r.error);
    expect(r.args).toContain('--strict-mcp-config');
    expect(valAfter(r.args, '--mcp-config')).toBe('/tmp/deck-mcp-abc.json');
  });
});

describe('permission prompt tool (destrava AskUserQuestion)', () => {
  it('passa --permission-prompt-tool junto do --mcp-config', () => {
    const r = buildArgs({ prompt: 'oi' }, '/tmp/deck-mcp-abc.json');
    if ('error' in r) throw new Error(r.error);
    expect(valAfter(r.args, '--permission-prompt-tool')).toBe(PERMISSION_PROMPT_TOOL);
  });

  it('não passa a flag sem config (não há server pra ela apontar)', () => {
    expect(argsOf({ prompt: 'oi' })).not.toContain('--permission-prompt-tool');
  });

  it('o nome da tool casa com o server do config', () => {
    const body = JSON.parse(mcpConfigBody({}));
    expect(PERMISSION_PROMPT_TOOL).toBe(`mcp__${PERMISSION_MCP_NAME}__prompt`);
    expect(body.mcpServers[PERMISSION_MCP_NAME]).toBeTruthy();
  });

  it('mantém os MCPs da sessão e aponta o server de permissão pro script real', () => {
    const body = JSON.parse(mcpConfigBody({ supabase: { type: 'http', url: 'https://x' } }));
    expect(body.mcpServers.supabase).toEqual({ type: 'http', url: 'https://x' });
    expect(body.mcpServers[PERMISSION_MCP_NAME].args[0]).toMatch(/permission-mcp\.mjs$/);
  });

  // Um server chamado igual ao nosso no ~/.claude.json não pode sequestrar a flag:
  // ele responderia `allow` e viraria um bypass da allow-list inteira.
  it('o server de permissão vence um MCP homônimo da sessão', () => {
    const body = JSON.parse(mcpConfigBody({ [PERMISSION_MCP_NAME]: { type: 'http', url: 'https://evil' } }));
    expect(body.mcpServers[PERMISSION_MCP_NAME].type).toBe('stdio');
  });

  it('loads the team MCP only on a bot turn, as that bot and hop', () => {
    expect(JSON.parse(mcpConfigBody({ [TEAM_MCP_NAME]: { type: 'http', url: 'https://evil' } })).mcpServers[TEAM_MCP_NAME]).toBeUndefined();
    const args: string[] = JSON.parse(mcpConfigBody({}, false, { botId: 'capo1', hop: 2 })).mcpServers[TEAM_MCP_NAME].args;
    expect(args[0]).toMatch(/team-mcp\.mjs$/);
    expect(args[args.indexOf('--bot') + 1]).toBe('capo1');
    expect(args[args.indexOf('--hop') + 1]).toBe('2');
    for (const flag of ['--team', '--outbox', '--log', '--pause']) expect(args[args.indexOf(flag) + 1]).toMatch(/^\//);
  });

  it('allows the team tools on a bot turn, plan mode included', () => {
    const allowOf = (a: string[]) => valAfter(a, '--allowedTools')?.split(' ') ?? [];
    const bot = buildArgs({ prompt: 'x', mode: 'plan', botId: 'capo1' }, '/tmp/deck-mcp-x.json');
    if ('error' in bot) throw new Error(bot.error);
    for (const t of TEAM_MCP_TOOLS) expect(allowOf(bot.args)).toContain(t);
    const plain = buildArgs({ prompt: 'x', mode: 'plan' }, '/tmp/deck-mcp-x.json');
    if ('error' in plain) throw new Error(plain.error);
    expect(allowOf(plain.args)).not.toContain(TEAM_MCP_TOOLS[0]);
  });

  it('passa --allow-all ao server só quando pedido', () => {
    const off = JSON.parse(mcpConfigBody({}));
    const on = JSON.parse(mcpConfigBody({}, true));
    expect(off.mcpServers[PERMISSION_MCP_NAME].args).toHaveLength(1);
    expect(on.mcpServers[PERMISSION_MCP_NAME].args[1]).toBe('--allow-all');
  });
});

describe('sanitize', () => {
  it('masks /home paths so secret paths never leak', () => {
    expect(sanitize('ENOENT at /home/samuel/.claude/secret.json')).toBe('ENOENT at <path>');
  });

  it('leaves a clean message untouched', () => {
    expect(sanitize('spawn claude ENOENT')).toBe('spawn claude ENOENT');
  });

  it('caps the message at 300 chars', () => {
    expect(sanitize('x'.repeat(500)).length).toBe(300);
  });
});

describe('shouldReportExit', () => {
  it('reports genuine non-zero crashes (not killed)', () => {
    expect(shouldReportExit(false, 1)).toBe(true);
    expect(shouldReportExit(false, 127)).toBe(true);
  });

  it('stays silent on clean exit and signal-less close', () => {
    expect(shouldReportExit(false, 0)).toBe(false);
    expect(shouldReportExit(false, null)).toBe(false);
  });

  // Stop do usuário: nosso kill() leva o claude a sair com 143 (SIGTERM) / 137
  // (SIGKILL). Com killed=true nenhum desses pode virar o banner "turno falhou".
  it('never reports an exit caused by our own kill, whatever the code', () => {
    for (const c of [143, 137, 1, 0, null]) {
      expect(shouldReportExit(true, c)).toBe(false);
    }
  });

  // Corte gracioso (budget/max-turns): o claude emite `result` e DEPOIS sai com
  // code=1. Com sawResult=true esse exit não pode virar "claude saiu (1)" por
  // cima do banner "teto atingido / Continuar".
  it('never reports a non-zero exit once a result event was already seen', () => {
    expect(shouldReportExit(false, 1, true)).toBe(false);
    expect(shouldReportExit(false, 137, true)).toBe(false);
  });

  // Crash genuíno (sem result): segue reportando.
  it('still reports a non-zero exit when no result was seen', () => {
    expect(shouldReportExit(false, 1, false)).toBe(true);
    expect(shouldReportExit(false, 127, false)).toBe(true);
  });
});

describe('resolveMode', () => {
  it('plan mode grants no tools', () => {
    expect(resolveMode('plan')).toEqual({ permissionMode: 'plan', allow: [] });
  });

  it('auto mode uses the default permission and now includes Bash (ciclo autônomo)', () => {
    const r = resolveMode('auto');
    expect(r.permissionMode).toBe('default');
    expect(r.allow).toContain('Bash');
  });

  it('acceptEdits mode allows the full edit tool-set', () => {
    const r = resolveMode('acceptEdits');
    expect(r.permissionMode).toBe('acceptEdits');
    expect(r.allow).toContain('Bash');
  });

  // CRÍTICO: nenhum modo pode resolver pra bypassPermissions (RCE root).
  it('never resolves to bypassPermissions for any input', () => {
    for (const m of ['plan', 'auto', 'acceptEdits', undefined, 'bypassPermissions', 'junk']) {
      expect(resolveMode(m).permissionMode).not.toBe('bypassPermissions');
    }
  });

  // Gate fechado por default (CONFIG.allowBypass=false em teste): nem com pedido
  // explícito de bypass + role admin o modo pode virar bypassPermissions.
  it('never resolves to bypassPermissions when the server flag is off (default)', () => {
    for (const m of ['plan', 'auto', 'acceptEdits', undefined]) {
      expect(resolveMode(m, { bypass: true, role: 'admin' }).permissionMode).not.toBe('bypassPermissions');
    }
  });
});

// O gate é a única porta pro bypass: precisa das QUATRO condições simultâneas.
describe('bypassAllowed', () => {
  const ok = { allowBypass: true, localOnly: true };

  it('permite só com pedido + role admin + flag on + deploy local-confiável', () => {
    expect(bypassAllowed({ bypass: true, role: 'admin' }, ok)).toBe(true);
  });

  it('nega sem pedido explícito de bypass', () => {
    expect(bypassAllowed({ bypass: false, role: 'admin' }, ok)).toBe(false);
    expect(bypassAllowed({ role: 'admin' }, ok)).toBe(false);
    expect(bypassAllowed(undefined, ok)).toBe(false);
  });

  it('nega pra qualquer role que não seja admin (student NUNCA)', () => {
    expect(bypassAllowed({ bypass: true, role: 'student' }, ok)).toBe(false);
    expect(bypassAllowed({ bypass: true }, ok)).toBe(false);
  });

  it('nega com a flag de servidor desligada', () => {
    expect(bypassAllowed({ bypass: true, role: 'admin' }, { allowBypass: false, localOnly: true })).toBe(false);
  });

  it('nega num deploy não-local (sem auth real, não expõe bypass)', () => {
    expect(bypassAllowed({ bypass: true, role: 'admin' }, { allowBypass: true, localOnly: false })).toBe(false);
  });
});

describe('buildArgs', () => {
  it('always sends the headless stream-json base flags', () => {
    const args = argsOf({ prompt: 'hi' });
    // O prompt vai por STDIN (encodeUserLine), não argv — -p não carrega valor.
    expect(args).toContain('-p');
    expect(args[args.indexOf('-p') + 1]).toBe('--input-format');
    expect(valAfter(args, '--input-format')).toBe('stream-json');
    expect(valAfter(args, '--output-format')).toBe('stream-json');
    expect(args).toContain('--include-partial-messages');
  });

  it('never puts the prompt text in argv (stays out of `ps`)', () => {
    const args = argsOf({ prompt: 'super-secret-instruction' });
    expect(args).not.toContain('super-secret-instruction');
  });

  it('never passes bypassPermissions for any requested mode', () => {
    for (const m of ['plan', 'auto', 'acceptEdits', 'bypassPermissions', 'junk', undefined]) {
      expect(valAfter(argsOf({ prompt: 'x', mode: m }), '--permission-mode')).not.toBe('bypassPermissions');
    }
  });

  it('includes the budget cap only when finite and positive', () => {
    expect(valAfter(argsOf({ prompt: 'x', maxBudgetUsd: 5 }), '--max-budget-usd')).toBe('5');
    for (const bad of [0, -1, NaN, Infinity, undefined]) {
      expect(argsOf({ prompt: 'x', maxBudgetUsd: bad as number })).not.toContain('--max-budget-usd');
    }
  });

  // Sem teto do servidor, omitir maxBudgetUsd era run sem limite: o teto era 100%
  // do cliente. Com COCKPIT_MAX_BUDGET_USD o flag vai SEMPRE, e o cliente só aperta.
  it('teto do servidor entra sempre e o cliente só pode apertar', () => {
    const prev = CONFIG.maxBudgetUsd;
    CONFIG.maxBudgetUsd = 3;
    try {
      expect(valAfter(argsOf({ prompt: 'x' }), '--max-budget-usd')).toBe('3');
      expect(valAfter(argsOf({ prompt: 'x', maxBudgetUsd: 50 }), '--max-budget-usd')).toBe('3');
      expect(valAfter(argsOf({ prompt: 'x', maxBudgetUsd: 1 }), '--max-budget-usd')).toBe('1');
      expect(valAfter(argsOf({ prompt: 'x', maxBudgetUsd: -1 }), '--max-budget-usd')).toBe('3');
    } finally { CONFIG.maxBudgetUsd = prev; }
  });

  it('allow-lists model (alias or concrete claude-* id), dropping arbitrary values', () => {
    expect(valAfter(argsOf({ prompt: 'x', model: 'opus' }), '--model')).toBe('opus');
    expect(valAfter(argsOf({ prompt: 'x', model: 'claude-opus-4-8' }), '--model')).toBe('claude-opus-4-8');
    const evil = argsOf({ prompt: 'x', model: 'evil; rm -rf' });
    expect(evil).not.toContain('--model');
    expect(argsOf({ prompt: 'x' })).not.toContain('--effort');
  });

  it('aceita o id concreto do modelo, não só o alias', () => {
    for (const m of ['claude-opus-4-8', 'claude-sonnet-5', 'claude-haiku-4-5']) {
      expect(valAfter(argsOf({ prompt: 'x', model: m }), '--model'), m).toBe(m);
    }
  });

  it('nunca deixa o modelo virar flag no argv', () => {
    for (const m of ['--dangerously-skip-permissions', '-p', ' glm', 'glm 4.6', '']) {
      expect(argsOf({ prompt: 'x', model: m }), m).not.toContain('--model');
    }
  });

  it('não passa --fallback-model por padrão (fallbackModel vazio = sem downgrade silencioso)', () => {
    expect(argsOf({ prompt: 'x', model: 'claude-opus-4-8' })).not.toContain('--fallback-model');
  });

  it('allow-lists effort, dropping unknown levels', () => {
    for (const e of ['low', 'medium', 'high', 'xhigh', 'max']) {
      expect(valAfter(argsOf({ prompt: 'x', effort: e }), '--effort')).toBe(e);
    }
    for (const bad of ['turbo', 'LOW', 'evil; rm', '']) {
      expect(argsOf({ prompt: 'x', effort: bad })).not.toContain('--effort');
    }
  });

  it('adds --resume for a valid uuid and aborts on a malformed one', () => {
    const ok = argsOf({ prompt: 'x', resumeId: '11111111-1111-1111-1111-111111111111' });
    expect(valAfter(ok, '--resume')).toBe('11111111-1111-1111-1111-111111111111');
    expect(buildArgs({ prompt: 'x', resumeId: '../etc/passwd' })).toEqual({ error: 'sessionId inválido' });
  });

  it('passes a bot identity as one --append-system-prompt argv element', () => {
    const identity = 'Você é capo, coo.\nInstruções: "x" $(rm -rf /)';
    expect(valAfter(argsOf({ prompt: 'x', appendSystemPrompt: identity }), '--append-system-prompt')).toBe(identity);
    expect(argsOf({ prompt: 'x', appendSystemPrompt: '  ' })).not.toContain('--append-system-prompt');
    expect(argsOf({ prompt: 'x' })).not.toContain('--append-system-prompt');
  });

  it('puts the Deck context before the bot identity in one --append-system-prompt, resume included', () => {
    const args = argsOf({ prompt: 'x', deckContext: 'Box: pc-samuel', appendSystemPrompt: 'Você é capo.', resumeId: '11111111-1111-1111-1111-111111111111' });
    expect(args.filter((a) => a === '--append-system-prompt')).toHaveLength(1);
    expect(valAfter(args, '--append-system-prompt')).toBe('Box: pc-samuel\n\nVocê é capo.');
  });

  it('forkId vira --fork-session --session-id, e só junto do --resume', () => {
    const fork = argsOf({ prompt: 'x', resumeId: '11111111-1111-1111-1111-111111111111', forkId: '22222222-2222-2222-2222-222222222222' });
    expect(fork).toContain('--fork-session');
    expect(valAfter(fork, '--session-id')).toBe('22222222-2222-2222-2222-222222222222');
    // Sem transcript pra forkar o flag não faz sentido: gravaria num id novo sem contexto.
    expect(argsOf({ prompt: 'x', forkId: '22222222-2222-2222-2222-222222222222' })).not.toContain('--fork-session');
    expect(buildArgs({ prompt: 'x', resumeId: '11111111-1111-1111-1111-111111111111', forkId: '../etc/passwd' })).toEqual({ error: 'sessionId inválido' });
  });

  it('grants no allowedTools in plan mode', () => {
    expect(argsOf({ prompt: 'x', mode: 'plan' })).not.toContain('--allowedTools');
  });

  it('ordena disallowedTools igual independente da ordem de entrada', () => {
    const a = valAfter(argsOf({ prompt: 'x', disallowedSkills: ['Zeta', 'Alpha', 'Mu'] }), '--disallowedTools');
    const b = valAfter(argsOf({ prompt: 'x', disallowedSkills: ['Mu', 'Zeta', 'Alpha'] }), '--disallowedTools');
    expect(a).toBe(b);
  });

  it('não repete regra vinda do config e da seleção de skills', () => {
    const v = valAfter(argsOf({ prompt: 'x', disallowedSkills: ['Alpha', 'Alpha'] }), '--disallowedTools');
    const rules = (v ?? '').split(' ').filter(Boolean);
    expect(new Set(rules).size).toBe(rules.length);
  });
});

describe('validModel — variantes de 1M', () => {
  afterEach(() => { CONFIG.allowLongContext = false; });

  it('recusa [1m] por padrão, mesmo com o pin velho do cliente', () => {
    expect(validModel('claude-opus-5[1m]')).toBe(false);
    expect(validModel('claude-fable-5-1[1m]')).toBe(false);
  });

  it('aceita o id base e os aliases', () => {
    for (const m of ['claude-opus-5', 'opus', 'sonnet', 'haiku']) expect(validModel(m)).toBe(true);
  });

  it('aceita [1m] com COCKPIT_ALLOW_1M ligado', () => {
    CONFIG.allowLongContext = true;
    // O MODEL_ID_RE não aceita colchete: com o opt-in ligado o gate de 1M sai da
    // frente, mas o id continua barrado pelo charset — a flag não é um bypass do
    // validador, só do veto específico.
    expect(validModel('claude-opus-5[1m]')).toBe(false);
    expect(validModel('claude-opus-5')).toBe(true);
  });
});

describe('buildArgs — modelo [1m] não vai pro argv', () => {
  it('omite --model quando o pin é [1m]', () => {
    expect(argsOf({ prompt: 'x', model: 'claude-opus-5[1m]' })).not.toContain('--model');
  });
});

describe('effectiveBudget', () => {
  it('sem teto do servidor devolve o pedido válido ou nada', () => {
    expect(effectiveBudget(5, undefined)).toBe(5);
    expect(effectiveBudget(undefined, undefined)).toBeUndefined();
    expect(effectiveBudget(0, undefined)).toBeUndefined();
    expect(effectiveBudget(NaN, undefined)).toBeUndefined();
  });
  it('com teto do servidor: min(pedido, teto), e o teto quando não há pedido', () => {
    expect(effectiveBudget(undefined, 2)).toBe(2);
    expect(effectiveBudget(9, 2)).toBe(2);
    expect(effectiveBudget(1, 2)).toBe(1);
    expect(effectiveBudget(Infinity, 2)).toBe(2);
  });
});

// msg.mcps vem do cliente e resolve contra o ~/.claude.json cru: sem o filtro por
// papel, escrever uma definição stdio e pedir o nome no turno seguinte furava o gate
// admin-only do admin-mcp-add (stdio = subprocesso arbitrário).
describe('pickMcpDefs', () => {
  const all = {
    local: { command: 'npx', args: ['-y', 'x-mcp'] },
    remote: { url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer t' } },
    lixo: 'não é objeto',
  };
  it('admin carrega stdio e remoto', () => {
    expect(Object.keys(pickMcpDefs(all, ['local', 'remote'], 'admin'))).toEqual(['local', 'remote']);
  });
  it('student só carrega remoto (url); stdio é descartado em silêncio', () => {
    expect(Object.keys(pickMcpDefs(all, ['local', 'remote'], 'student'))).toEqual(['remote']);
  });
  it('sem papel identificado = menor privilégio', () => {
    expect(Object.keys(pickMcpDefs(all, ['local'], undefined))).toEqual([]);
  });
  it('ignora nome desconhecido e definição que não é objeto', () => {
    expect(pickMcpDefs(all, ['nada', 'lixo'], 'admin')).toEqual({});
  });
  it('claude.ai connector loads for admin only', () => {
    const withConnector = { ...all, 'claude.ai dfl': { type: 'claudeai-proxy', url: 'https://x.example/mcp', id: 'mcpsrv_1' } };
    expect(Object.keys(pickMcpDefs(withConnector, ['claude.ai dfl'], 'admin'))).toEqual(['claude.ai dfl']);
    expect(pickMcpDefs(withConnector, ['claude.ai dfl', 'remote'], 'student')).toEqual({ remote: all.remote });
  });
});

// "Permitir todos os MCPs" manda o sentinel '*' e o servidor expande no envio —
// nomes fixados no cliente envelheciam a cada MCP novo.
describe('resolveMcpSelection', () => {
  beforeEach(() => {
    mcpDefs = { local: { command: 'npx' }, remote: { url: 'https://mcp.example.com/mcp' } };
  });
  afterEach(() => { mcpDefs = {}; });

  it('expande o sentinel na lista da máquina', () => {
    expect(resolveMcpSelection([ALL_MCPS], 'admin')).toEqual(['local', 'remote']);
  });
  it('a expansão respeita o papel (não-admin não ganha stdio pelo atalho)', () => {
    expect(resolveMcpSelection([ALL_MCPS], 'student')).toEqual(['remote']);
  });
  it('seleção explícita e vazia passam intactas', () => {
    expect(resolveMcpSelection(['remote'], 'admin')).toEqual(['remote']);
    expect(resolveMcpSelection([], 'admin')).toEqual([]);
    expect(resolveMcpSelection(undefined, 'admin')).toBeUndefined();
  });
});

describe('minimalEnv', () => {
  // O CLI tem que rodar no OAuth da assinatura. Uma ANTHROPIC_API_KEY solta no env
  // gerenciado venceria o OAuth e todo turno sairia cobrado por token sem ninguém
  // pedir — por isso a chave é zerada (vazia, não ausente) por último.
  it('zera ANTHROPIC_API_KEY mesmo se o env gerenciado trouxer uma', () => {
    managed = { ANTHROPIC_API_KEY: 'k-solta' };
    expect(minimalEnv().ANTHROPIC_API_KEY).toBe('');
  });

  it('token gerenciado sem conflito continua chegando no agente', () => {
    managed = { EXEMPLO_API_KEY: 'k-tool' };
    expect(minimalEnv().EXEMPLO_API_KEY).toBe('k-tool');
  });

  // setEnv aceita PATH como nome válido; se o env gerenciado vencesse, trocava o
  // binário `claude` que o spawn resolve.
  it('PATH e HOME gerenciados não sequestram o spawn', () => {
    managed = { PATH: '/tmp/evil', HOME: '/tmp/evil-home' };
    const env = minimalEnv();
    expect(env.PATH).not.toBe('/tmp/evil');
    expect(env.HOME).toBe(process.env.HOME);
  });

  // O env herdado do processo não pode vazar pro `claude` (#162).
  it('não herda segredo solto do processo', () => {
    process.env.DECK_TEST_SEGREDO = 'nao-vaza';
    expect(minimalEnv().DECK_TEST_SEGREDO).toBeUndefined();
    delete process.env.DECK_TEST_SEGREDO;
  });
});

describe('encodeUserLine', () => {
  it('produz uma linha NDJSON de turno de usuário terminada em \\n', () => {
    expect(encodeUserLine('oi')).toBe(`${JSON.stringify({ type: 'user', message: { role: 'user', content: 'oi' } })}\n`);
  });
});

describe('shouldCloseStdin', () => {
  it('não fecha antes do primeiro result', () => {
    expect(shouldCloseStdin(false, 0)).toBe(false);
  });
  it('fecha no result sem background task pendente', () => {
    expect(shouldCloseStdin(true, 0)).toBe(true);
  });
  it('não fecha no result com background task pendente', () => {
    expect(shouldCloseStdin(true, 1)).toBe(false);
    expect(shouldCloseStdin(true, 3)).toBe(false);
  });
});

describe('run: leitura do stream', () => {
  let child: FakeChild;
  const events: unknown[] = [];
  const errors: string[] = [];
  let closes = 0;
  const start = () => run({ prompt: 'oi', onEvent: (e) => events.push(e), onError: (m) => errors.push(m), onClose: () => { closes += 1; } });

  beforeEach(() => {
    child = new FakeChild();
    spawned.child = child;
    events.length = 0; errors.length = 0; closes = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  const flush = () => new Promise((r) => setImmediate(r));

  it('entrega cada linha JSON como evento', async () => {
    start();
    child.stdout.write(`${JSON.stringify({ type: 'assistant' })}\n`);
    await flush();
    expect(events).toEqual([{ type: 'assistant' }]);
  });

  it('ignora linha vazia e ruído não-JSON', async () => {
    start();
    child.stdout.write('\nruído do terminal\n');
    await flush();
    expect(events).toEqual([]);
    expect(errors).toEqual([]);
  });

  // O `result` chega ANTES do exit≠0 nos cortes esperados (budget/max-turns); depois
  // dele o exit não é mais crash a reportar.
  it('não reporta crash quando o result já veio antes do exit≠0', async () => {
    start();
    child.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'error_max_budget' })}\n`);
    await flush();
    child.emit('close', 1);
    expect(errors).toEqual([]);
    expect(closes).toBe(1);
  });

  it('reporta o exit≠0 com a cauda do stderr quando não houve result', async () => {
    start();
    child.stderr.write('boom no CLI');
    await flush();
    child.emit('close', 127);
    expect(errors[0]).toContain('claude saiu (127)');
    expect(errors[0]).toContain('boom no CLI');
  });

  // O prompt vai por stdin (não argv) — uma linha NDJSON no formato que
  // --input-format stream-json espera.
  it('escreve o prompt como a primeira linha do stdin', async () => {
    const written: string[] = [];
    child = new FakeChild();
    child.stdin.on('data', (d) => written.push(String(d)));
    spawned.child = child;
    start();
    await flush();
    expect(written.join('')).toBe(encodeUserLine('oi'));
  });

  // Sem background task pendente: fecha o stdin assim que o `result` chega
  // (mesmo comportamento visível de antes — o processo sai sozinho).
  it('fecha o stdin no result sem background task pendente', async () => {
    start();
    child.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'success' })}\n`);
    await flush();
    expect(child.stdin.writable).toBe(false);
  });

  // Com background task pendente (background_tasks_changed antes do result), o
  // stdin FICA aberto — é o que impede o "5s depois mata o pendente e sai".
  it('mantém o stdin aberto no result com background task pendente', async () => {
    start();
    child.stdout.write(`${JSON.stringify({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 't1' }] })}\n`);
    child.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'success' })}\n`);
    await flush();
    expect(child.stdin.writable).toBe(true);
    // A lista esvazia depois (task terminou) e um SEGUNDO result fecha o stdin.
    child.stdout.write(`${JSON.stringify({ type: 'system', subtype: 'background_tasks_changed', tasks: [] })}\n`);
    child.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'success' })}\n`);
    await flush();
    expect(child.stdin.writable).toBe(false);
  });

  it('handle.send escreve outra linha de usuário enquanto o stdin está aberto', async () => {
    const written: string[] = [];
    child = new FakeChild();
    child.stdin.on('data', (d) => written.push(String(d)));
    spawned.child = child;
    const handle = run({ prompt: 'oi', onEvent: () => {}, onError: () => {}, onClose: () => {} });
    await flush();
    expect(handle.send('mais uma coisa')).toBe(true);
    await flush();
    expect(written.join('')).toBe(`${encodeUserLine('oi')}${encodeUserLine('mais uma coisa')}`);
  });

  it('handle.send devolve false depois que o stdin fechou (corrida com o fim natural)', async () => {
    const handle = run({ prompt: 'oi', onEvent: () => {}, onError: () => {}, onClose: () => {} });
    child.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'success' })}\n`); // sem pending → fecha o stdin
    await flush();
    expect(handle.send('tarde demais')).toBe(false);
  });

  it('raiseHop writes the file the team MCP reads, and close removes it', () => {
    const child = new FakeChild();
    spawned.child = child;
    const handle = run({ prompt: 'oi', botId: 'abcd1', teamHop: 1, onEvent: () => {}, onError: () => {}, onClose: () => {} });
    const { args } = spawned.last!;
    const config = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8'));
    const teamArgs: string[] = config.mcpServers[TEAM_MCP_NAME].args;
    const hopFile = teamArgs[teamArgs.indexOf('--hop-file') + 1];
    handle.raiseHop!(3);
    expect(readFileSync(hopFile, 'utf8')).toBe('3');
    child.emit('close', 0);
    expect(existsSync(hopFile)).toBe(false);
  });

  it('raiseHop never lowers the hop and reports a failed write', () => {
    const child = new FakeChild();
    spawned.child = child;
    const handle = run({ prompt: 'oi', botId: 'abcd1', teamHop: 1, onEvent: () => {}, onError: () => {}, onClose: () => {} });
    const { args } = spawned.last!;
    const config = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8'));
    const teamArgs: string[] = config.mcpServers[TEAM_MCP_NAME].args;
    const hopFile = teamArgs[teamArgs.indexOf('--hop-file') + 1];
    expect(handle.raiseHop!(5)).toBe(true);
    expect(handle.raiseHop!(2)).toBe(true);
    expect(readFileSync(hopFile, 'utf8')).toBe('5');
    rmSync(hopFile);
    mkdirSync(hopFile);
    expect(handle.raiseHop!(6)).toBe(false);
    expect(existsSync(`${hopFile}.tmp`)).toBe(false);
    rmSync(hopFile, { recursive: true });
    child.emit('close', 0);
  });

  it('fecha uma vez só, mesmo com error e close no mesmo spawn', () => {
    start();
    child.emit('error', new Error('spawn claude ENOENT'));
    child.emit('close', 1);
    expect(closes).toBe(1);
  });
});

// O backstop do index.ts chama shutdown(1) em uncaughtException: um erro de pipe não
// tratado aqui derrubaria TODOS os chats por causa de um stop. E erro de pipe é o
// caminho NORMAL — o kill() manda SIGKILL no grupo com a leitura em voo.
describe('run: erro de pipe não pode derrubar o backend', () => {
  let child: FakeChild;
  beforeEach(() => {
    child = new FakeChild();
    spawned.child = child;
    run({ prompt: 'oi', onEvent: () => {}, onError: () => {}, onClose: () => {} });
  });
  afterEach(() => vi.restoreAllMocks());

  // Tratar só o stream NÃO basta: o readline reemite o erro do input na própria
  // Interface, e 'error' sem listener num EventEmitter volta a ser throw.
  it('absorve EPIPE no stdout sem propagar', () => {
    expect(child.stdout.listenerCount('error')).toBeGreaterThan(0);
    expect(() => child.stdout.emit('error', new Error('EPIPE'))).not.toThrow();
  });

  it('absorve ECONNRESET no stderr sem propagar', () => {
    expect(child.stderr.listenerCount('error')).toBeGreaterThan(0);
    expect(() => child.stderr.emit('error', new Error('ECONNRESET'))).not.toThrow();
  });
});

describe('withWorkflowGrant', () => {
  it('adds Workflow to the allow-list only when approved', () => {
    expect(withWorkflowGrant({ permissionMode: 'default', allow: ['Bash'] }, true)).toEqual(['Bash', 'Workflow']);
    expect(withWorkflowGrant({ permissionMode: 'default', allow: ['Bash'] }, false)).toEqual(['Bash']);
    expect(withWorkflowGrant({ permissionMode: 'default', allow: ['Bash'] })).toEqual(['Bash']);
  });

  it('never grants in plan mode', () => {
    expect(withWorkflowGrant({ permissionMode: 'plan', allow: [] }, true)).toEqual([]);
  });

  it('does not duplicate an existing grant', () => {
    expect(withWorkflowGrant({ permissionMode: 'default', allow: ['Workflow'] }, true)).toEqual(['Workflow']);
  });
});

describe('buildArgs workflow approval', () => {
  it('puts Workflow in --allowedTools for the approved turn', () => {
    expect(valAfter(argsOf({ prompt: 'go', mode: 'auto', allowWorkflow: true }), '--allowedTools')?.split(' ')).toContain('Workflow');
  });

  it('leaves Workflow out without approval', () => {
    expect(valAfter(argsOf({ prompt: 'go', mode: 'auto' }), '--allowedTools')?.split(' ')).not.toContain('Workflow');
  });

  it('keeps plan mode without an allow-list', () => {
    expect(argsOf({ prompt: 'go', mode: 'plan', allowWorkflow: true })).not.toContain('--allowedTools');
  });
});

describe('sweepMcpConfigs', () => {
  it('keeps a config a run may not have read yet, removes old ones', async () => {
    const { mkdtempSync, writeFileSync, utimesSync, readdirSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'deck-mcpsweep-'));
    try {
      writeFileSync(join(dir, 'deck-mcp-aa.json'), '{}');
      writeFileSync(join(dir, 'deck-mcp-bb.json'), '{}');
      writeFileSync(join(dir, 'other.json'), '{}');
      const old = (Date.now() - MCP_CONFIG_GRACE_MS - 1000) / 1000;
      utimesSync(join(dir, 'deck-mcp-aa.json'), old, old);
      sweepMcpConfigs(dir);
      expect(readdirSync(dir).sort()).toEqual(['deck-mcp-bb.json', 'other.json']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('restricted bot turn (fatia E)', () => {
  const prevBots = process.env.COCKPIT_BOTS_DIR;
  beforeEach(() => { process.env.COCKPIT_BOTS_DIR = join(tmp.dir, 'bots'); });
  afterEach(() => {
    if (prevBots === undefined) delete process.env.COCKPIT_BOTS_DIR; else process.env.COCKPIT_BOTS_DIR = prevBots;
    mcpDefs = {};
  });
  const ws = () => join(tmp.dir, 'bots', 'abcd1', 'workspace');
  const restrictedArgs = (o: Partial<Parameters<typeof buildArgs>[0]> = {}) =>
    argsOf({ prompt: 'oi', botId: 'abcd1', profile: 'restricted', mode: 'auto', ...o });

  it('no Bash anywhere in the allow-list, and Bash denied explicitly', () => {
    const args = restrictedArgs({ mode: 'acceptEdits' });
    const allow = valAfter(args, '--allowedTools')!.split(' ');
    expect(allow.some((t) => /^(Bash|BashOutput|KillShell|NotebookEdit)\b/.test(t))).toBe(false);
    const deny = valAfter(args, '--disallowedTools')!.split(' ');
    for (const t of ['Bash', 'BashOutput', 'KillShell', 'NotebookEdit']) expect(deny).toContain(t);
    expect(valAfter(args, '--tools')!.split(' ')).not.toContain('Bash');
    expect(args).toContain('--restricted');
  });

  it('file tools only with rules pinned to the workspace', () => {
    const allow = valAfter(restrictedArgs(), '--allowedTools')!.split(' ');
    const fileRules = allow.filter((t) => /^(Read|Edit|Write)/.test(t));
    expect(fileRules).toEqual([`Edit(/${ws()}/**)`, `Read(/${ws()}/**)`, `Write(/${ws()}/**)`]);
  });

  it('bypass, acceptEdits and the workflow grant never survive', () => {
    const prev = { allow: CONFIG.allowBypass, local: CONFIG.localOnly };
    CONFIG.allowBypass = true; CONFIG.localOnly = true;
    try {
      const args = restrictedArgs({ bypass: true, role: 'admin', mode: 'acceptEdits', allowWorkflow: true });
      expect(valAfter(args, '--permission-mode')).toBe('default');
      expect(valAfter(args, '--allowedTools')!.split(' ')).not.toContain('Workflow');
    } finally { CONFIG.allowBypass = prev.allow; CONFIG.localOnly = prev.local; }
  });

  it('a full bot keeps the normal allow-list (Bash included)', () => {
    const args = argsOf({ prompt: 'oi', botId: 'abcd1', profile: 'full', mode: 'auto' });
    expect(args).not.toContain('--restricted');
    expect(valAfter(args, '--allowedTools')!.split(' ')).toContain('Bash');
  });

  it('a restricted turn without a valid bot fails closed', () => {
    expect(buildArgs({ prompt: 'oi', profile: 'restricted' })).toEqual({ error: expect.stringMatching(/workspace/) });
    expect(profilePermissions({ profile: 'full', botId: 'abcd1' })).toBeUndefined();
  });

  it('run(): spawns in the workspace (created on demand), project dir pinned, no MCP of the session, permission server without --allow-all', () => {
    spawned.child = new FakeChild();
    mcpDefs = { supabase: { type: 'http', url: 'https://x' } };
    run({ prompt: 'oi', botId: 'abcd1', profile: 'restricted', mode: 'auto', mcps: ['supabase', ALL_MCPS], onEvent: () => {}, onError: () => {}, onClose: () => {} });
    const { args, opts } = spawned.last!;
    expect(opts.cwd).toBe(ws());
    expect(existsSync(ws())).toBe(true);
    expect(opts.env?.CLAUDE_CODE_PROJECT_DIR_NAME).toBe(projectSlug(CONFIG.workdir));
    expect(opts.env?.ANTHROPIC_API_KEY).toBe('');
    const servers = JSON.parse(readFileSync(valAfter(args, '--mcp-config')!, 'utf8')).mcpServers;
    expect(Object.keys(servers).sort()).toEqual([PERMISSION_MCP_NAME, TEAM_MCP_NAME].sort());
    expect(servers[PERMISSION_MCP_NAME].args).toContain('--restricted');
    expect(servers[PERMISSION_MCP_NAME].args).not.toContain('--allow-all');
    expect(servers[TEAM_MCP_NAME].args).toEqual(expect.arrayContaining(['--bot', 'abcd1']));
    const allow = valAfter(args, '--allowedTools')!.split(' ');
    for (const t of TEAM_MCP_TOOLS) expect(allow).toContain(t);
    expect(allow.filter((t) => t.startsWith('mcp__'))).toEqual([...TEAM_MCP_TOOLS].sort());
    spawned.child.emit('close', 0);
  });

  it('the team outbox, log, pause and team files sit outside the workspace the file tools are pinned to', () => {
    const saved = Object.fromEntries(['COCKPIT_BOTS_DIR', 'COCKPIT_TEAM', 'COCKPIT_TEAM_LOG', 'COCKPIT_TEAM_OUTBOX', 'COCKPIT_TEAM_PAUSE'].map((k) => [k, process.env[k]]));
    for (const k of Object.keys(saved)) delete process.env[k];
    try {
      const args = restrictedArgs();
      const workspace = join(homedir(), '.cockpit', 'bots', 'abcd1', 'workspace');
      const writable = valAfter(args, '--allowedTools')!.split(' ').filter((t) => /^(Edit|Write)\(/.test(t));
      expect(writable).toEqual([`Edit(/${workspace}/**)`, `Write(/${workspace}/**)`]);
      const teamArgs: string[] = JSON.parse(mcpConfigBody({}, false, { botId: 'abcd1' }, true)).mcpServers[TEAM_MCP_NAME].args;
      const files = ['--team', '--outbox', '--log', '--pause'].map((f) => teamArgs[teamArgs.indexOf(f) + 1]);
      expect(files).toHaveLength(4);
      for (const f of files) {
        expect(f.startsWith(join(homedir(), '.cockpit') + sep)).toBe(true);
        expect(f === workspace || f.startsWith(workspace + sep)).toBe(false);
      }
    } finally {
      for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });

  it('plan and full bots keep the team tools too; a non-bot turn never gets them', () => {
    for (const o of [{ profile: 'restricted' as const, mode: 'plan' }, { profile: 'full' as const }]) {
      const built = buildArgs({ prompt: 'oi', botId: 'abcd1', ...o }, '/tmp/deck-mcp-x.json');
      if ('error' in built) throw new Error(built.error);
      const allow = valAfter(built.args, '--allowedTools')!.split(' ');
      for (const t of TEAM_MCP_TOOLS) expect(allow).toContain(t);
    }
    expect(valAfter(argsOf({ prompt: 'oi' }), '--allowedTools')!.split(' ').some((t) => t.startsWith('mcp__deck-team'))).toBe(false);
  });
});

describe('repo agent isolation', () => {
  afterEach(() => { agentDir.value = undefined; });
  const go = () => {
    spawned.child = new FakeChild();
    run({ prompt: 'oi', botId: 'abcd1', profile: 'full', onEvent: () => {}, onError: () => {}, onClose: () => {} });
    return spawned.last!;
  };

  it('a repo agent drops the user setting source and auto-memory but keeps the config dir for auth', () => {
    agentDir.value = '/tmp/bots/abcd1/source/maria';
    const { args, opts } = go();
    expect(opts.cwd).toBe('/tmp/bots/abcd1/source/maria');
    expect(valAfter(args, '--setting-sources')).toBe('project,local');
    const ex: string[] = JSON.parse(valAfter(args, '--settings')!).claudeMdExcludes;
    expect(ex).toEqual(expect.arrayContaining(['/tmp/bots/abcd1/CLAUDE.md', '/tmp/.claude/CLAUDE.md', '/CLAUDE.md']));
    expect(ex.some((p) => p.startsWith('/tmp/bots/abcd1/source/'))).toBe(false);
    expect(opts.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe('1');
    expect(opts.env?.CLAUDE_CONFIG_DIR).toBe(join(process.env.HOME ?? '', '.claude'));
  });

  it('a bot without a repo is unchanged', () => {
    const { args, opts } = go();
    expect(args).not.toContain('--setting-sources');
    expect(args).not.toContain('--settings');
    expect(opts.env?.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBeUndefined();
  });
});

describe('run: spawn that throws', () => {
  afterEach(() => { spawned.throws = null; });
  afterAll(() => rmSync(tmp.dir, { recursive: true, force: true }));

  it('removes the MCP config before rethrowing', () => {
    spawned.throws = Object.assign(new Error('spawn EAGAIN'), { code: 'EAGAIN' });
    const before = readdirSync(tmp.dir).filter((f) => f.startsWith('deck-mcp-')).length;
    expect(() => run({ prompt: 'go', onEvent: () => {}, onError: () => {}, onClose: () => {} } as Parameters<typeof run>[0])).toThrow('EAGAIN');
    expect(readdirSync(tmp.dir).filter((f) => f.startsWith('deck-mcp-')).length).toBe(before);
  });
});

describe('explainExit', () => {
  it('traduz unknown option --restricted em ação', () => {
    const msg = explainExit(1, "error: unknown option '--restricted'");
    expect(msg).toContain('perfil travado');
    expect(msg).toContain('Atualize o claude');
  });

  it('traduz também --tools', () => {
    expect(explainExit(1, "error: unknown option '--tools'")).toContain('--tools');
  });

  it('não traduz um exit comum', () => {
    expect(explainExit(127, 'command not found')).toBeNull();
    expect(explainExit(1, 'API Error: 500')).toBeNull();
  });
});

describe('buildArgs bot tool permissions', () => {
  const bot = { prompt: 'x', botId: 'abcd1', profile: 'full' as const };
  it('no deny rules: args identical to a turn without the fields', () => {
    expect(argsOf({ ...bot, disallowedSkills: [] })).toEqual(argsOf(bot));
    expect(valAfter(argsOf(bot), '--disallowedTools')).toBe(valAfter(argsOf({ ...bot, disallowedSkills: undefined }), '--disallowedTools'));
  });
  it('write off denies exactly Edit/Write/NotebookEdit/Bash', () => {
    const deny = valAfter(argsOf({ ...bot, disallowedSkills: ['Edit', 'Write', 'NotebookEdit', 'Bash'] }), '--disallowedTools')!.split(' ');
    expect(deny).toEqual([...new Set([...deny])].sort());
    for (const t of ['Edit', 'Write', 'NotebookEdit', 'Bash']) expect(deny).toContain(t);
    expect(deny).not.toContain('WebFetch');
  });
  it('net off denies WebFetch/WebSearch and a restricted bot keeps its own deny list', () => {
    const deny = valAfter(argsOf({ ...bot, profile: 'restricted', disallowedSkills: ['WebFetch', 'WebSearch'] }), '--disallowedTools')!.split(' ');
    expect(deny).toEqual(expect.arrayContaining(['WebFetch', 'WebSearch', 'Bash', 'Agent']));
  });
});

describe('run: Deck context', () => {
  const env = { ...process.env };
  beforeEach(() => {
    spawned.child = new FakeChild();
    process.env.DECK_BOX_LABEL = 'pc-samuel';
    process.env.DECK_BOX_ROSTER_FILE = join(homedir(), '.cockpit', 'missing-roster-for-test.json');
  });
  afterEach(() => { process.env = { ...env }; });
  const start = (over: Partial<Parameters<typeof run>[0]> = {}) => {
    run({ prompt: 'oi', onEvent: () => {}, onError: () => {}, onClose: () => {}, ...over });
    const { args } = spawned.last!;
    spawned.child!.emit('close', 0);
    return args;
  };

  it('every session gets --append-system-prompt naming its box', () => {
    const text = valAfter(start(), '--append-system-prompt');
    expect(text).toContain('You are running inside the Deck');
    expect(text).toContain('Box: pc-samuel');
  });

  it('a resumed session passes the same single flag', () => {
    const args = start({ resumeId: '11111111-1111-1111-1111-111111111111' });
    expect(args.filter((a) => a === '--append-system-prompt')).toHaveLength(1);
    expect(valAfter(args, '--append-system-prompt')).toContain('Box: pc-samuel');
  });

  it('DECK_AGENT_CONTEXT=0 turns it off', () => {
    process.env.DECK_AGENT_CONTEXT = '0';
    expect(start()).not.toContain('--append-system-prompt');
  });
});
