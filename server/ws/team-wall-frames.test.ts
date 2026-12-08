import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { TeamWall } from '../../shared/team-wall';
import { clearLive, recordLiveTool } from '../agent-live';
import { _resetWallEvents, recordWallEvent } from '../wall-events';
import { authorize } from './authz';
import { _resetTeamWallCache, sendTeamWall, teamWallSnapshot } from './team-wall-frames';

const team = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../team', () => ({ getTeam: async () => { team.calls++; return [{ id: 'a', name: 'Ana', sessionId: 's1', persona: 'PERSONA-SECRET' }]; } }));
vi.mock('../team-pending', () => ({ readPendingQuestions: () => [] }));
vi.mock('./runs', () => ({ botLiveCount: () => 1, botLiveKey: () => 'k' }));

const socket = () => {
  const walls: TeamWall[] = [];
  const ws = { OPEN: 1, readyState: 1, send: (raw: string) => { walls.push(JSON.parse(raw).wall); } } as unknown as WebSocket;
  return { ws, walls };
};

describe('team-wall frame', () => {
  beforeEach(() => { clearLive(); _resetWallEvents(); _resetTeamWallCache(); team.calls = 0; });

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

  it('answers every pull from one shared computation', async () => {
    const tabs = [socket(), socket(), socket()];
    await Promise.all(tabs.map((t) => sendTeamWall(t.ws)));
    await sendTeamWall(tabs[0].ws);
    expect(team.calls).toBe(1);
    expect(tabs.map((t) => t.walls.length)).toEqual([2, 1, 1]);
  });

  it('shows a sound recorded after the cached wall at once and plays it once', async () => {
    const tab = socket();
    await sendTeamWall(tab.ws);
    // What a tab does with the events: play only seqs above the highest seen.
    let seen = Math.max(0, ...tab.walls[0].events.map((e) => e.seq));
    recordWallEvent('a', 'replied');
    const played: number[] = [];
    for (let i = 0; i < 3; i++) {
      await sendTeamWall(tab.ws);
      const fresh = tab.walls.at(-1)!.events.filter((e) => e.seq > seen);
      seen = Math.max(seen, ...fresh.map((e) => e.seq));
      played.push(...fresh.map((e) => e.seq));
    }
    expect(played).toHaveLength(1);
    expect(team.calls).toBe(2);
  });
});
