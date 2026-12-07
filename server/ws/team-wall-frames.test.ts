import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLive, recordLiveTool } from '../agent-live';
import { authorize } from './authz';
import { teamWallSnapshot } from './team-wall-frames';

vi.mock('../team', () => ({ getTeam: async () => [{ id: 'a', name: 'Ana', sessionId: 's1', persona: 'PERSONA-SECRET' }] }));
vi.mock('../team-pending', () => ({ readPendingQuestions: () => [] }));
vi.mock('./runs', () => ({ botLiveCount: () => 1, botLiveKey: () => 'k' }));

describe('team-wall frame', () => {
  beforeEach(() => clearLive());

  it('is readable by a student', () => {
    expect(authorize('student', 'team-wall-get')).toBe(true);
  });

  it('carries no command, path, diff, todo or session id', async () => {
    recordLiveTool('a', {
      id: 't', name: 'Bash', label: 'LABEL-SECRET', command: 'echo CMD-SECRET', status: 'running', output: ['OUT-SECRET'],
      todos: [{ content: 'TODO-SECRET', status: 'in_progress' }],
      diff: { path: '/x/PATH-SECRET', old: 'OLD-SECRET', new: 'NEW-SECRET' },
    });
    const wall = await teamWallSnapshot(1);
    expect(wall).toEqual({ at: 1, items: [{ agentId: 'a', nome: 'Ana', status: 'working', ultimoPasso: 'running', paralelas: 0, slotExtra: null }], events: [] });
    expect(JSON.stringify(wall)).not.toMatch(/SECRET|s1/);
  });
});
