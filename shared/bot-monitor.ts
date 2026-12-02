export type MonitorTool = 'shell' | 'edit' | 'read' | 'web' | 'mcp' | 'agent';

export type MonitorKind = 'user' | 'assistant' | 'thinking' | 'tool';

// One line of a bot's live turn, already redacted on the server. Admin only.
export interface MonitorLine {
  id: string;
  kind: MonitorKind;
  text: string;
  tool?: MonitorTool;
  at: number;
}

export type MonitorStatus = 'loading' | 'live' | 'no-session' | 'denied';

export const MONITOR_MAX_LINES = 200;
export const MONITOR_LINE_MAX = 4_000;

export interface MonitorSnapshot {
  botId: string;
  status: Exclude<MonitorStatus, 'loading'>;
  lines: MonitorLine[];
}

export type MonitorChunk =
  | { kind: 'line'; line: MonitorLine }
  | { kind: 'append'; id: string; text: string };
