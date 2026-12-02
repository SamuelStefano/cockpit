import { describe, expect, it } from 'vitest';
import { buildTeamWall, TEAM_WALL_STEPS, wallStepOfTool, type TeamWallInput } from './team-wall';

const input = (over: Partial<TeamWallInput> = {}): TeamWallInput => ({
  team: [{ id: 'a', name: 'Ana', sessionId: 's1' }],
  liveCount: () => 0,
  waiting: new Set(),
  runningTool: () => undefined,
  events: [],
  now: 5,
  ...over,
});
const one = (over: Partial<TeamWallInput> = {}) => buildTeamWall(input(over)).items[0];

describe('team wall', () => {
  it('maps tools to a closed set of steps', () => {
    expect(wallStepOfTool('Bash')).toBe('running');
    expect(wallStepOfTool('mcp__deck-team__team_send')).toBe('messaging');
    for (const name of ['mcp__x__secret_token_abc', 'constructor', '__proto__', '']) expect(wallStepOfTool(name)).toBe('tool');
    expect(TEAM_WALL_STEPS).toContain(wallStepOfTool('Read'));
  });

  it('derives status and step', () => {
    expect(one()).toEqual({ agentId: 'a', nome: 'Ana', status: 'idle', ultimoPasso: 'idle', paralelas: 0, slotExtra: null });
    expect(one({ team: [{ id: 'a', name: 'Ana' }] }).status).toBe('offline');
    expect(one({ liveCount: () => 1 })).toMatchObject({ status: 'working', ultimoPasso: 'thinking' });
    expect(one({ liveCount: () => 3, runningTool: () => 'Edit' })).toMatchObject({ ultimoPasso: 'editing', paralelas: 2, slotExtra: null });
    expect(one({ liveCount: () => 1, waiting: new Set(['a']), runningTool: () => 'Bash' })).toMatchObject({ status: 'waiting', ultimoPasso: 'waiting' });
  });

  it('passes only events of agents in the team', () => {
    const e = (agentId: string) => ({ seq: 1, agentId, kind: 'spoke' as const, at: 1 });
    expect(buildTeamWall(input({ events: [e('a'), e('gone')] })).events).toEqual([e('a')]);
  });

  it('never reports a leftover tool of an agent that is not running', () => {
    expect(one({ runningTool: () => 'Bash' }).ultimoPasso).toBe('idle');
  });
});
