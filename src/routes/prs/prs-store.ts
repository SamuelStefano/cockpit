import type { PrsSnapshot, SessionPrs } from '../../../shared/prs';
import { currentBoxId } from '../../cockpit/boxes-store';

// Last good lists, kept across reloads so the panel paints before the box answers.
// Bump the version when PrSummary changes shape: an older entry is dropped, not painted.
// Keyed by box: another machine's list must never paint under this one's name.
const sessionsKey = () => `cockpit.prs.sessions.v1.${currentBoxId() ?? 'local'}`;
const snapshotKey = () => `cockpit.prs.snapshot.v1.${currentBoxId() ?? 'local'}`;
const MAX_SESSIONS = 20;
const MAX_PRS_PER_LIST = 60;

export interface StoredSession { session: SessionPrs; receivedAt: number }
export interface StoredSnapshot { snapshot: PrsSnapshot; receivedAt: number }

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const defaultStore = (): Store | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

function readJson(key: string, store: Store | null): unknown {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeJson(key: string, value: unknown, store: Store | null): void {
  try { store?.setItem(key, JSON.stringify(value)); } catch { /* quota or private mode: only costs the instant paint */ }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readSessions(store: Store | null): Record<string, StoredSession> {
  const raw = readJson(sessionsKey(), store);
  if (!isObj(raw)) return {};
  const out: Record<string, StoredSession> = {};
  for (const [id, e] of Object.entries(raw)) {
    if (!isObj(e) || typeof e.receivedAt !== 'number' || !isObj(e.session) || !Array.isArray(e.session.prs)) continue;
    out[id] = e as unknown as StoredSession;
  }
  return out;
}

export function loadStoredSession(sessionId: string, store: Store | null = defaultStore()): StoredSession | null {
  return readSessions(store)[sessionId] ?? null;
}

export function saveStoredSession(sessionId: string, session: SessionPrs, receivedAt: number, store: Store | null = defaultStore()): void {
  if (!session.prs) return;
  const all = readSessions(store);
  delete all[sessionId];
  const entry: StoredSession = { session: { ...session, error: undefined, loadingRepos: undefined, prs: session.prs.slice(0, MAX_PRS_PER_LIST) }, receivedAt };
  const kept = Object.entries({ ...all, [sessionId]: entry }).sort((a, b) => b[1].receivedAt - a[1].receivedAt).slice(0, MAX_SESSIONS);
  writeJson(sessionsKey(), Object.fromEntries(kept), store);
}

export function loadStoredSnapshot(store: Store | null = defaultStore()): StoredSnapshot | null {
  const raw = readJson(snapshotKey(), store);
  if (!isObj(raw) || typeof raw.receivedAt !== 'number' || !isObj(raw.snapshot)) return null;
  const s = raw.snapshot;
  if (!Array.isArray(s.mine) || !Array.isArray(s.merged) || !Array.isArray(s.review)) return null;
  return raw as unknown as StoredSnapshot;
}

export function saveStoredSnapshot(snapshot: PrsSnapshot, receivedAt: number, store: Store | null = defaultStore()): void {
  if (snapshot.error) return;
  const cap = <T>(l: T[]) => l.slice(0, MAX_PRS_PER_LIST * 2);
  writeJson(snapshotKey(), { snapshot: { ...snapshot, mine: cap(snapshot.mine), merged: cap(snapshot.merged), review: cap(snapshot.review) }, receivedAt }, store);
}

export function clearStoredPrs(store: Pick<Storage, 'length' | 'key' | 'removeItem'> | null = defaultClearStore()): void {
  if (!store) return;
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k?.startsWith('cockpit.prs.')) keys.push(k); }
  for (const k of keys) store.removeItem(k);
}

function defaultClearStore(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
