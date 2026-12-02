// The monitor wall: one tile per agent, readable by every role. Ids, the bot's name
// and enums only: no prompt, command, path or reply text ever enters this payload.
export const TEAM_WALL_STATUSES = ['working', 'waiting', 'idle', 'offline'] as const;
export type TeamWallStatus = (typeof TEAM_WALL_STATUSES)[number];

export const TEAM_WALL_STEPS = [
  'thinking', 'reading', 'editing', 'running', 'searching', 'web', 'delegating', 'messaging', 'tool', 'waiting', 'idle',
] as const;
export type TeamWallStep = (typeof TEAM_WALL_STEPS)[number];

export interface TeamWallItem {
  agentId: string;
  nome: string;
  status: TeamWallStatus;
  ultimoPasso: TeamWallStep;
  // Live conversations of this agent beyond the one its tile shows.
  slotExtra: number;
}

export interface TeamWall { at: number; items: TeamWallItem[] }

const STEP_BY_TOOL = new Map<string, TeamWallStep>([
  ['Read', 'reading'],
  ['Edit', 'editing'], ['MultiEdit', 'editing'], ['Write', 'editing'], ['NotebookEdit', 'editing'],
  ['Bash', 'running'],
  ['Grep', 'searching'], ['Glob', 'searching'], ['ToolSearch', 'searching'],
  ['WebFetch', 'web'], ['WebSearch', 'web'],
  ['Agent', 'delegating'], ['Task', 'delegating'], ['Workflow', 'delegating'],
  ['mcp__deck-team__team_send', 'messaging'],
]);

// A tool name is free text (any MCP server picks its own): unknown ones collapse to 'tool'.
export const wallStepOfTool = (name: string): TeamWallStep => STEP_BY_TOOL.get(name) ?? 'tool';

export interface TeamWallInput {
  team: { id: string; name: string; sessionId?: string }[];
  // Live conversations per agent id; absent or 0 = none running.
  liveCount: (botId: string, sessionId?: string) => number;
  waiting: ReadonlySet<string>;
  // The tool running right now for an agent, if any.
  runningTool: (botId: string) => string | undefined;
  now: number;
}

export function buildTeamWall(i: TeamWallInput): TeamWall {
  const items = i.team.map((b): TeamWallItem => {
    const count = i.liveCount(b.id, b.sessionId);
    const status: TeamWallStatus = i.waiting.has(b.id) ? 'waiting' : count > 0 ? 'working' : b.sessionId ? 'idle' : 'offline';
    const tool = status === 'working' ? i.runningTool(b.id) : undefined;
    const ultimoPasso: TeamWallStep =
      status === 'waiting' ? 'waiting' : status !== 'working' ? 'idle' : tool ? wallStepOfTool(tool) : 'thinking';
    return { agentId: b.id, nome: b.name, status, ultimoPasso, slotExtra: Math.max(0, count - 1) };
  });
  return { at: i.now, items };
}
