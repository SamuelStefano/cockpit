import { describe, it, expect, beforeEach } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(__dirname, 'team-mcp.mjs');
let dir = '';
const paths = () => ({ team: join(dir, 'team.json'), outbox: join(dir, 'outbox'), log: join(dir, 'log.jsonl'), pause: join(dir, 'paused.json'), planner: join(dir, 'planner.json') });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deck-team-mcp-'));
  writeFileSync(paths().team, JSON.stringify([
    { id: 'lead1', name: 'growth-lead', label: 'lead', primary: true },
    { id: 'ativ1', name: 'growth-ativacao', label: 'ativação', parentId: 'lead1' },
  ]));
  writeFileSync(paths().planner, JSON.stringify({ tasks: [
    { id: 'mine', title: 'Minha', column: 'today', ownerBotId: 'lead1' },
    { id: 'fin', title: 'Feita', column: 'done', ownerBotId: 'lead1' },
    { id: 'theirs', title: 'Dele', column: 'week', ownerBotId: 'ativ1' },
    { id: 'free', title: 'Livre', column: 'backlog' },
  ] }));
});

function argv(hop = 0, waitMs = 0): string[] {
  const p = paths();
  return [SCRIPT, '--bot', 'lead1', '--hop', String(hop), '--team', p.team, '--outbox', p.outbox, '--log', p.log, '--pause', p.pause, '--planner', p.planner, '--wait-ms', String(waitMs)];
}

function talk(frames: unknown[], args = argv(), onSpawn?: () => void): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (c) => { out += c; });
    child.on('error', reject);
    child.on('close', () => resolve(out.split('\n').filter(Boolean).map((l) => JSON.parse(l))));
    for (const f of frames) child.stdin.write(`${JSON.stringify(f)}\n`);
    child.stdin.end();
    onSpawn?.();
  });
}

const call = (name: string, args: Record<string, unknown> = {}, id = 2) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const textOf = (frame: any): string => frame.result.content[0].text;
const spooled = () => (existsSync(paths().outbox) ? readdirSync(paths().outbox).filter((f) => f.endsWith('.json')) : []);

describe('team-mcp', () => {
  it('handshakes and lists its four tools', async () => {
    const [init, list] = await talk([
      { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    ]);
    expect(init.result.serverInfo.name).toBe('deck-team');
    expect(list.result.tools.map((t: any) => t.name)).toEqual(['team_list', 'team_send', 'team_tasks', 'team_task_done', 'team_handoff']);
  });

  it('team_list names the team, the boss and who the caller is', async () => {
    const [r] = await talk([call('team_list')]);
    expect(textOf(r)).toContain('growth-lead (você) — principal');
    expect(textOf(r)).toContain('growth-ativacao; cargo: ativação; chefe: growth-lead');
  });

  it('team_send writes one spool file with hop+1 and the recipient id', async () => {
    const [r] = await talk([call('team_send', { to: 'Growth-Ativacao', text: 'proponha 1 ação' })], argv(2));
    expect(textOf(r)).toMatch(/enfileirada/i);
    const files = spooled();
    expect(files).toHaveLength(1);
    const body = JSON.parse(readFileSync(join(paths().outbox, files[0]), 'utf8'));
    expect(body).toMatchObject({ from: 'lead1', to: 'ativ1', text: 'proponha 1 ação', hop: 3 });
    expect(files[0]).toBe(`${body.id}.json`);
  });

  it('takes the higher hop from the hop file written after spawn', async () => {
    const hopFile = join(dir, 'hop');
    writeFileSync(hopFile, '4');
    await talk([call('team_send', { to: 'growth-ativacao', text: 'oi' })], [...argv(1), '--hop-file', hopFile]);
    expect(JSON.parse(readFileSync(join(paths().outbox, spooled()[0]), 'utf8')).hop).toBe(5);
  });

  it('uses the spawn hop when the hop file was never written', async () => {
    await talk([call('team_send', { to: 'growth-ativacao', text: 'oi' })], [...argv(1), '--hop-file', join(dir, 'absent')]);
    expect(JSON.parse(readFileSync(join(paths().outbox, spooled()[0]), 'utf8')).hop).toBe(2);
  });

  it.each(['', 'abc', '3x'])('refuses to send or hand off when the hop file holds %j', async (content) => {
    const hopFile = join(dir, 'hop');
    writeFileSync(hopFile, content);
    const handoffArgs = { taskId: 'mine', to: 'growth-ativacao', done: 'a', pending: 'b', reason: 'c', switchPoint: 'd' };
    const replies = await talk([call('team_send', { to: 'growth-ativacao', text: 'oi' }), call('team_handoff', handoffArgs, 3)], [...argv(1), '--hop-file', hopFile]);
    expect(replies.map((r) => r.result.isError)).toEqual([true, true]);
    expect(spooled()).toEqual([]);
  });

  it('reports the outcome the backend logged', async () => {
    const answered = talk([call('team_send', { to: 'growth-ativacao', text: 'oi' })], argv(0, 3000), () => {
      const t = setInterval(() => {
        const [f] = spooled();
        if (!f) return;
        clearInterval(t);
        const id = f.replace(/\.json$/, '');
        appendFileSync(paths().log, `${JSON.stringify({ id, from: 'lead1', to: 'ativ1', text: 'oi', ts: 1, hop: 1, status: 'queued' })}\n`);
      }, 50);
    });
    const [r] = await answered;
    expect(textOf(r)).toMatch(/ocupado/);
  });

  it('refuses an unknown bot and a message to itself without spooling', async () => {
    const [a, b] = await talk([call('team_send', { to: 'ninguem', text: 'x' }), call('team_send', { to: 'growth-lead', text: 'x' }, 3)]);
    expect(a.result.isError).toBe(true);
    expect(b.result.isError).toBe(true);
    expect(spooled()).toEqual([]);
  });

  it('tells the model a paused team blocks, while still spooling for the log', async () => {
    writeFileSync(paths().pause, JSON.stringify({ paused: true }));
    const [r] = await talk([call('team_send', { to: 'growth-ativacao', text: 'x' })]);
    expect(textOf(r)).toMatch(/Bloqueada \(equipe pausada\)/);
    expect(spooled()).toHaveLength(1);
  });

  it('tells the model a chain at the hard ceiling is held as a suspected loop', async () => {
    const [r] = await talk([call('team_send', { to: 'growth-ativacao', text: 'x' })], argv(23));
    expect(textOf(r)).toMatch(/cadeia longa demais \(24 saltos\), possível loop/);
  });

  it('leaves a send past hop 6 to the backend and reports a deferred delivery', async () => {
    const answered = talk([call('team_send', { to: 'growth-ativacao', text: 'oi' })], argv(5, 3000), () => {
      const t = setInterval(() => {
        const [f] = spooled();
        if (!f) return;
        clearInterval(t);
        const id = f.replace(/\.json$/, '');
        appendFileSync(paths().log, `${JSON.stringify({ id, from: 'lead1', to: 'ativ1', text: 'oi', ts: 1, hop: 6, status: 'queued', deferred: true })}\n`);
      }, 50);
    });
    const [r] = await answered;
    expect(textOf(r)).toMatch(/Adiada pela cadeia longa \(6 saltos\)/);
    expect(textOf(r)).toMatch(/próximo turno livre/);
  });

  it('cuts a handoff at hop 12 between a boss and a direct subordinate', async () => {
    const [a] = await talk([call('team_handoff', ho)], argv(10));
    expect(textOf(a)).toMatch(/enfileirada/i);
    const [b] = await talk([call('team_handoff', ho)], argv(11));
    expect(textOf(b)).toMatch(/cadeia longa demais \(12 saltos\)/);
  });

  it('team_tasks lists only the caller\'s open tasks', async () => {
    const [r] = await talk([call('team_tasks')]);
    expect(textOf(r)).toBe('- mine — Minha (today)');
  });

  const ho = { taskId: 'mine', to: 'growth-ativacao', done: 'd', pending: 'p', reason: 'r', switchPoint: 's' };

  it('team_handoff spools the handoff as the server-side caller, ignoring any from in input', async () => {
    const [r] = await talk([call('team_handoff', { ...ho, from: 'ativ1' })]);
    expect(textOf(r)).toMatch(/enfileirada/i);
    const [f] = spooled();
    const body = JSON.parse(readFileSync(join(paths().outbox, f), 'utf8'));
    expect(body).toMatchObject({ from: 'lead1', to: 'ativ1', text: '', hop: 1, handoff: { taskId: 'mine', done: 'd', pending: 'p', reason: 'r', switchPoint: 's' } });
  });

  it('team_handoff refuses a task owned by someone else, an unknown task and empty fields', async () => {
    const rs = await talk([
      call('team_handoff', { ...ho, taskId: 'theirs' }, 2),
      call('team_handoff', { ...ho, taskId: 'nope' }, 3),
      call('team_handoff', { ...ho, done: ' ' }, 4),
      call('team_handoff', { ...ho, to: 'growth-lead' }, 5),
    ]);
    expect(rs.every((r) => r.result.isError)).toBe(true);
    expect(textOf(rs[0])).toMatch(/não é o dono/);
    expect(spooled()).toEqual([]);
  });

  it('team_handoff accepts an unowned task', async () => {
    const [r] = await talk([call('team_handoff', { ...ho, taskId: 'free' })]);
    expect(r.result.isError).toBeUndefined();
    expect(spooled()).toHaveLength(1);
  });
});
