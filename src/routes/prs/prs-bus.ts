import type { ClientMsg, ServerMsg } from '../../../shared/protocol';
import type { PrDetail, PrDiff, PrsSnapshot, SessionPrs } from '../../../shared/prs';

// Bridge between the /prs page and the socket owned by useCockpit — same shape as
// bench-bus, so the page stays out of useCockpit's 2k lines. State lives here and
// survives navigating away, so coming back to /prs paints the last snapshot at once.
export interface DetailEntry { detail: PrDetail | null; loading: boolean; error?: string }
export interface DiffEntry { diff: PrDiff | null; loading: boolean; error?: string }
// `hydrating`: the full list was asked and has not answered; the count-only ask
// answering first must not make the panel look done.
export interface SessionEntry { session: SessionPrs | null; hydrating: boolean }
export interface MergeResult { ok: boolean; message?: string }

// `refused`: the box answered the PR frames with a generic error (an agent older than the
// relay's permissions); `timeout`: it never answered. Both mean "update the Deck there".
export type PrsUnavailable = 'refused' | 'timeout';

export interface PrsState {
  snapshot: PrsSnapshot | null;
  loading: boolean;
  unavailable: PrsUnavailable | null;
  details: Record<string, DetailEntry>;
  diffs: Record<string, DiffEntry>;
  sessions: Record<string, SessionEntry>;
}

type Pending = { done: (r: MergeResult) => void; timer: ReturnType<typeof setTimeout> };

let sender: ((m: ClientMsg) => boolean) | null = null;
const EMPTY: PrsState = { snapshot: null, loading: false, unavailable: null, details: {}, diffs: {}, sessions: {} };
let state: PrsState = EMPTY;
const listeners = new Set<() => void>();
const pending = new Map<string, Pending>();
let seq = 0;

const MERGE_TIMEOUT_MS = 60_000;

function set(next: Partial<PrsState>): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

const LIST_TIMEOUT_MS = 20_000;
const REFUSAL_WINDOW_MS = 6_000;
let listTimer: ReturnType<typeof setTimeout> | null = null;
let lastAsk = 0;

export const PRS_UNAVAILABLE_MESSAGE: Record<PrsUnavailable, string> = {
  refused: 'Esta máquina recusou o pedido de PRs, provavelmente porque o Deck dela está desatualizado. Atualize o Deck nela e tente de novo.',
  timeout: 'Esta máquina não respondeu. Se o Deck dela está desatualizado, atualize o Deck nela e tente de novo.',
};

function clearListTimer(): void {
  if (listTimer) clearTimeout(listTimer);
  listTimer = null;
}

function startListTimer(): void {
  clearListTimer();
  listTimer = setTimeout(() => {
    listTimer = null;
    if (!state.loading) return;
    set({ loading: false, unavailable: state.snapshot ? state.unavailable : 'timeout' });
  }, LIST_TIMEOUT_MS);
}

export function setPrsSender(fn: ((m: ClientMsg) => boolean) | null): void {
  sender = fn;
  if (fn && state.unavailable) set({ unavailable: null });
}

export function clearPrsUnavailable(): void {
  if (state.unavailable) set({ unavailable: null });
}

// The relay answers a PR frame it does not know with a keyless generic error. Claims it only
// right after a PR ask, so a refusal of anything else still reaches the user.
export function notePrsRefusal(message: string, now = Date.now()): boolean {
  if (!/sem permiss/i.test(message) || now - lastAsk > REFUSAL_WINDOW_MS) return false;
  clearListTimer();
  const error = PRS_UNAVAILABLE_MESSAGE.refused;
  function stop<T extends { loading: boolean; error?: string }>(m: Record<string, T>): Record<string, T> {
    return Object.fromEntries(Object.entries(m).map(([k, e]) => [k, e.loading ? ({ ...e, loading: false, error } as T) : e]));
  }
  for (const t of sessionTimers.values()) clearTimeout(t);
  sessionTimers.clear();
  const sessions = Object.fromEntries(Object.entries(state.sessions).map(([id, e]) => [id, e.hydrating ? { ...e, hydrating: false } : e]));
  set({ loading: false, unavailable: 'refused', details: stop(state.details), diffs: stop(state.diffs), sessions });
  return true;
}

export function subscribePrs(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export const getPrsState = (): PrsState => state;

export function requestPrs(force = false): boolean {
  if (state.unavailable === 'refused' && !force) return false;
  if (!sender?.({ t: 'prs-get', force })) return false;
  lastAsk = Date.now();
  startListTimer();
  set({ loading: true, unavailable: null });
  return true;
}

export function requestPrDetail(url: string): boolean {
  if (state.unavailable === 'refused') return false;
  if (!sender?.({ t: 'prs-detail-get', url })) return false;
  lastAsk = Date.now();
  const prev = state.details[url];
  set({ details: { ...state.details, [url]: { detail: prev?.detail ?? null, loading: true } } });
  return true;
}

// A box whose agent predates the diff frame never answers it: without this the tab
// would sit on a skeleton forever.
const DIFF_TIMEOUT_MS = 25_000;
const diffTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearDiffTimer(url: string): void {
  const t = diffTimers.get(url);
  if (t) clearTimeout(t);
  diffTimers.delete(url);
}

export function requestPrDiff(url: string): boolean {
  if (!sender?.({ t: 'prs-diff-get', url })) {
    set({ diffs: { ...state.diffs, [url]: { diff: state.diffs[url]?.diff ?? null, loading: false, error: 'sem conexão com o servidor' } } });
    return false;
  }
  lastAsk = Date.now();
  clearDiffTimer(url);
  diffTimers.set(url, setTimeout(() => {
    diffTimers.delete(url);
    if (!state.diffs[url]?.loading) return;
    set({ diffs: { ...state.diffs, [url]: { diff: state.diffs[url]?.diff ?? null, loading: false, error: 'O servidor não respondeu. Se esta máquina está com o Deck antigo, atualize o agente dela.' } } });
  }, DIFF_TIMEOUT_MS));
  set({ diffs: { ...state.diffs, [url]: { diff: state.diffs[url]?.diff ?? null, loading: true } } });
  return true;
}

// An older agent sends a detail without the newer lists.
const withDefaults = (d: PrDetail | null): PrDetail | null => (d ? { ...d, threads: d.threads ?? [], commits: d.commits ?? [], commitCount: d.commitCount ?? 0 } : d);

const SESSION_TIMEOUT_MS = 25_000;
const sessionTimers = new Map<string, ReturnType<typeof setTimeout>>();

function settleSession(sessionId: string, patch: Partial<SessionEntry>): void {
  const t = sessionTimers.get(sessionId);
  if (t) clearTimeout(t);
  sessionTimers.delete(sessionId);
  const prev = state.sessions[sessionId] ?? { session: null, hydrating: false };
  set({ sessions: { ...state.sessions, [sessionId]: { ...prev, ...patch } } });
}

const EMPTY_SESSION = (sessionId: string, error: string): SessionPrs => ({ sessionId, createdUrls: [], mentionedUrls: [], error });

export function requestSessionPrs(sessionId: string, hydrate: boolean): boolean {
  if (state.unavailable === 'refused') return false;
  if (!sender?.({ t: 'prs-session-get', sessionId, hydrate })) return false;
  lastAsk = Date.now();
  if (!hydrate) return true;
  settleSession(sessionId, { hydrating: true });
  // A dropped frame or a box on an older agent never answers: stop the skeleton.
  sessionTimers.set(sessionId, setTimeout(() => {
    const prev = state.sessions[sessionId]?.session;
    settleSession(sessionId, { hydrating: false, session: prev ? { ...prev, error: 'O servidor não respondeu.' } : EMPTY_SESSION(sessionId, 'O servidor não respondeu.') });
  }, SESSION_TIMEOUT_MS));
  return true;
}

export function mergePr(url: string, confirm?: string): Promise<MergeResult> {
  if (!sender) return Promise.resolve({ ok: false, message: 'sem conexão com o servidor' });
  const reqId = `m${Date.now().toString(36)}${seq++}`;
  return new Promise<MergeResult>((done) => {
    const timer = setTimeout(() => { pending.delete(reqId); done({ ok: false, message: 'merge sem resposta — confira no GitHub' }); }, MERGE_TIMEOUT_MS);
    pending.set(reqId, { done, timer });
    if (!sender?.({ t: 'prs-merge', reqId, url, confirmText: confirm })) {
      pending.delete(reqId);
      clearTimeout(timer);
      done({ ok: false, message: 'sem conexão com o servidor' });
    }
  });
}

export function failAllPrsPending(reason = 'conexão caiu durante o merge — confira no GitHub'): void {
  const all = [...pending.values()];
  pending.clear();
  for (const p of all) { clearTimeout(p.timer); p.done({ ok: false, message: reason }); }
  if (state.loading) set({ loading: false });
}

// The chat panels hold their own copies of the PR: without this they would keep
// offering "Mergear" on something that just merged.
function markMergedInSessions(url: string): void {
  const sessions = Object.fromEntries(Object.entries(state.sessions).map(([id, e]) => {
    if (!e.session?.prs?.some((p) => p.url === url && p.state === 'open')) return [id, e];
    const prs = e.session.prs.map((p) => (p.url === url ? { ...p, state: 'merged' as const, mergedAt: new Date().toISOString() } : p));
    return [id, { ...e, session: { ...e.session, prs } }];
  }));
  set({ sessions });
}

export function prsDispatch(msg: ServerMsg): void {
  if (msg.t === 'prs') {
    if (msg.pending === true) startListTimer(); else clearListTimer();
    set({ snapshot: msg.snapshot, loading: msg.pending === true, unavailable: null });
    return;
  }
  if (msg.t === 'prs-diff') {
    clearDiffTimer(msg.url);
    set({ diffs: { ...state.diffs, [msg.url]: { diff: msg.diff ?? state.diffs[msg.url]?.diff ?? null, loading: false, error: msg.error } } });
    return;
  }
  if (msg.t === 'prs-session') {
    const id = msg.session.sessionId;
    const prev = state.sessions[id];
    const full = !!msg.session.prs || !!msg.session.error;
    // A count-only answer must not wipe the hydrated list the panel is showing.
    const session = msg.session.prs || !prev?.session?.prs ? msg.session : { ...msg.session, prs: prev.session.prs };
    if (full || !prev?.hydrating) settleSession(id, { session, hydrating: false });
    else set({ sessions: { ...state.sessions, [id]: { session, hydrating: true } } });
    return;
  }
  if (msg.t === 'prs-detail') {
    set({ details: { ...state.details, [msg.url]: { detail: withDefaults(msg.detail) ?? state.details[msg.url]?.detail ?? null, loading: false, error: msg.error } } });
    return;
  }
  if (msg.t === 'prs-merge-result') {
    const p = pending.get(msg.reqId);
    if (!p) return;
    pending.delete(msg.reqId);
    clearTimeout(p.timer);
    p.done({ ok: msg.ok, message: msg.message });
    if (msg.ok) markMergedInSessions(msg.url);
  }
}

export function resetPrsBus(): void {
  failAllPrsPending();
  for (const url of [...diffTimers.keys()]) clearDiffTimer(url);
  for (const t of sessionTimers.values()) clearTimeout(t);
  sessionTimers.clear();
  clearListTimer();
  lastAsk = 0;
  state = EMPTY;
}
