import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { WebSocket } from 'ws';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sent = vi.hoisted(() => ({ fn: vi.fn() }));
const computer = vi.hoisted(() => ({ fn: vi.fn() }));
const history = vi.hoisted(() => ({ recordSave: vi.fn(async () => true) }));

vi.mock('./broadcast', () => ({ send: sent.fn }));
vi.mock('../team', () => ({ getTeam: async () => [{ id: 'capo1' }] }));
vi.mock('../team-computer', () => ({ botComputer: computer.fn }));
vi.mock('../agents-repo/history', () => history);

import { ownBotId, saveBotFile, sendBotComputer, studentStep } from './team-files-frames';

const pane = {
  cwd: '~/bots/capo1/workspace',
  files: 2,
  bytes: 10,
  truncated: false,
  termId: 'bot-capo1',
  termAlive: true,
  preview: ['cat ~/.grok/auth.json', 'sk-secret'],
};

describe('ownBotId', () => {
  it('serves only a bot of the team', () => {
    const team = [{ id: 'capo1' }];
    expect(ownBotId(team, 'capo1')).toBe('capo1');
    expect(ownBotId(team, 'gone11')).toBeUndefined();
    expect(ownBotId(team, 42)).toBeUndefined();
  });
});

describe('studentStep', () => {
  it('masks a token-looking step', () => {
    const out = studentStep(`Pushing with ${'ghp_'}${'a1B2'.repeat(9)} now`, '~/bots/capo1/workspace', '/home/u');
    expect(out).not.toContain('ghp_');
    expect(out).toContain('••••');
  });

  it('hides the workspace and home paths in a path-looking step', () => {
    const cwd = '~/bots/capo1/workspace';
    expect(studentStep('Editing /home/u/bots/capo1/workspace/src/a.ts', cwd, '/home/u')).toBe('Editing workspace/src/a.ts');
    expect(studentStep('Editing ~/bots/capo1/workspace/src/a.ts', cwd, '/home/u')).toBe('Editing workspace/src/a.ts');
    expect(studentStep('Reading /home/u/.config/x.json', cwd, '/home/u')).toBe('Reading ~/.config/x.json');
    expect(studentStep('Editing /srv/deck-bots/capo1/workspace/b.ts', '/srv/deck-bots/capo1/workspace', '/home/u')).toBe('Editing workspace/b.ts');
  });

  it('hides any bots-root path, a trailing slash cwd and a home of one character', () => {
    expect(studentStep('Reading /srv/deck-bots/other9/workspace/x.ts and /opt/b/y', '/srv/deck-bots/capo1/workspace/', '/home/u', '/srv/deck-bots')).toBe('Reading workspace and /opt/b/y');
    expect(studentStep('Editing /srv/deck-bots/capo1/workspace/src/a.ts', '/srv/deck-bots/capo1/workspace/', '/home/u', '/srv/deck-bots')).toBe('Editing workspace/src/a.ts');
    expect(studentStep('Running ls /tmp/x', '~/w', '/', '/srv/deck-bots')).toBe('Running ls /tmp/x');
  });

  it('keeps ordinary text and an empty step', () => {
    expect(studentStep('Running the tests', '~/w', '/home/u')).toBe('Running the tests');
    expect(studentStep(undefined, '~/w', '/home/u')).toBeUndefined();
  });
});

describe('sendBotComputer preview policy', () => {
  const ws = { readyState: 1, OPEN: 1 } as unknown as WebSocket;
  beforeEach(() => {
    vi.clearAllMocks();
    computer.fn.mockResolvedValue(pane);
  });

  it('admin receives the pane lines', async () => {
    await sendBotComputer(ws, 'capo1', 'admin');
    expect(sent.fn).toHaveBeenCalledWith(ws, { t: 'team-computer', botId: 'capo1', computer: pane });
  });

  it('student receives disk/state with a fixed cwd label and an empty preview', async () => {
    await sendBotComputer(ws, 'capo1', 'student');
    expect(sent.fn).toHaveBeenCalledWith(ws, {
      t: 'team-computer',
      botId: 'capo1',
      computer: { ...pane, cwd: 'workspace', preview: [] },
    });
  });

  it('student never receives an absolute workspace path; admin does', async () => {
    computer.fn.mockResolvedValue({ ...pane, cwd: '/srv/deck-bots/capo1/workspace' });
    await sendBotComputer(ws, 'capo1', 'student');
    await sendBotComputer(ws, 'capo1');
    await sendBotComputer(ws, 'capo1', 'admin');
    const cwds = sent.fn.mock.calls.map((c) => (c[1] as { computer: { cwd: string } }).computer.cwd);
    expect(cwds).toEqual(['workspace', 'workspace', '/srv/deck-bots/capo1/workspace']);
  });

  it('missing role is fail-closed (empty preview)', async () => {
    await sendBotComputer(ws, 'capo1');
    const payload = sent.fn.mock.calls[0][1] as { computer: { preview: string[] } };
    expect(payload.computer.preview).toEqual([]);
  });

  it('student gets step/tool but never the diff, command or terminal of the live view', async () => {
    computer.fn.mockResolvedValue({ ...pane, live: { at: 1, status: 'running', step: 'Testing', stepIndex: 1, stepTotal: 2, tool: 'Edit', command: 'x', file: { path: 'a', diff: 'd', truncated: false }, terminal: ['t'] } });
    await sendBotComputer(ws, 'capo1', 'student');
    const live = (sent.fn.mock.calls[0][1] as any).computer.live;
    expect(live).toEqual({ at: 1, status: 'running', step: 'Testing', stepIndex: 1, stepTotal: 2, tool: 'editing' });
  });

  it('student never receives a raw tool name, admin keeps it', async () => {
    computer.fn.mockResolvedValue({ ...pane, live: { at: 1, status: 'running', tool: 'mcp__secret__thing' } });
    await sendBotComputer(ws, 'capo1', 'student');
    await sendBotComputer(ws, 'capo1', 'admin');
    const [student, admin] = sent.fn.mock.calls.map((c) => c[1] as any);
    expect(JSON.stringify(student)).not.toContain('mcp__secret__thing');
    expect(student.computer.live.tool).toBe('tool');
    expect(admin.computer.live.tool).toBe('mcp__secret__thing');
  });

  it('student step is scrubbed in the frame; admin keeps the raw live record', async () => {
    const step = 'export TOKEN=abc123def456 && edit /srv/deck-bots/capo1/workspace/a.ts';
    computer.fn.mockResolvedValue({ ...pane, cwd: '/srv/deck-bots/capo1/workspace', live: { at: 1, status: 'running', step, tool: 'Bash' } });
    await sendBotComputer(ws, 'capo1', 'student');
    await sendBotComputer(ws, 'capo1', 'admin');
    const [student, admin] = sent.fn.mock.calls.map((c) => (c[1] as any).computer.live.step);
    expect(student).toBe('export TOKEN=•••• && edit workspace/a.ts');
    expect(admin).toBe(step);
  });

  it('unknown bot gets nothing', async () => {
    await sendBotComputer(ws, 'other1', 'admin');
    expect(computer.fn).not.toHaveBeenCalled();
  });
});

describe('saveBotFile scoping', () => {
  const ws = { readyState: 1, OPEN: 1 } as unknown as WebSocket;
  beforeEach(() => vi.clearAllMocks());

  it('a student cannot write a bot outside the team', async () => {
    await saveBotFile(ws, 'other1', '.claude/settings.json', '{}', undefined, 'student');
    expect(sent.fn).toHaveBeenCalledWith(ws, expect.objectContaining({ t: 'team-file-saved', ok: false, error: 'bot não encontrado' }));
    expect(history.recordSave).not.toHaveBeenCalled();
  });

  it('commits a successful save to the agents repo', async () => {
    process.env.COCKPIT_BOTS_DIR = mkdtempSync(join(tmpdir(), 'bots-'));
    mkdirSync(join(process.env.COCKPIT_BOTS_DIR, 'capo1', 'workspace'), { recursive: true });
    await saveBotFile(ws, 'capo1', 'CLAUDE.md', '# oi', undefined, 'admin');
    expect(sent.fn).toHaveBeenCalledWith(ws, expect.objectContaining({ t: 'team-file-saved', ok: true }));
    expect(history.recordSave).toHaveBeenCalledWith('capo1', 'capo1', 'CLAUDE.md');
  });
});
