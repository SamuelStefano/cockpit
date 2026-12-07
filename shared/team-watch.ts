// Admin-only live view of a bot's session, shown in the village modal. The canvas
// never receives any of this: text only flows into the modal, already masked.

export const WATCH_MAX_ITEMS = 120;
export const WATCH_TEXT_MAX = 4000;
export const WATCH_COMMAND_MAX = 1000;

export type WatchState = 'ready' | 'no-session' | 'error';

export type WatchItem =
  | { kind: 'message'; id: string; role: 'user' | 'assistant'; text: string; ts?: number }
  | { kind: 'thinking'; id: string; text: string }
  | { kind: 'command'; id: string; command: string; status: 'running' | 'done' | 'error'; exit?: number };

export type WatchChunk =
  | { kind: 'delta'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'command'; item: Extract<WatchItem, { kind: 'command' }> }
  | { kind: 'done' }
  | { kind: 'error'; message: string };
