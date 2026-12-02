import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { CONFIG } from '../config';
import { PR_URL_RE, type PrSummary, type SessionPrs } from '../../shared/prs';
import { sessionPath } from '../sessions/records';
import { peekPrSessions } from './pr-sessions';
import { graphql, ghError } from './prs';
import { LIST_FIELDS, prFromNode } from './prs-parse';

const run = promisify(execFile);

const MENTION_CAP = 40;
const CHUNK = 20;
const HYDRATE_TTL_MS = 60_000;
const PR_ANY_RE = 'https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[0-9]+';

// Pure: the pr-link records (created) and every PR URL in file order (mentioned),
// the latter ordered by last appearance, most recent first.
export function urlListsFrom(prLinkLines: string, allUrls: string): { createdUrls: string[]; mentionedUrls: string[] } {
  const created: string[] = [];
  for (const line of prLinkLines.split('\n')) {
    if (!line.includes('"pr-link"')) continue;
    try {
      const o = JSON.parse(line) as { type?: unknown; prUrl?: unknown };
      if (o.type === 'pr-link' && typeof o.prUrl === 'string' && PR_URL_RE.test(o.prUrl) && !created.includes(o.prUrl)) created.push(o.prUrl);
    } catch { /* torn line */ }
  }
  const createdSet = new Set(created);
  const last = new Map<string, number>();
  allUrls.split('\n').forEach((u, i) => { if (PR_URL_RE.test(u) && !createdSet.has(u)) last.set(u, i); });
  const mentionedUrls = [...last].sort((a, b) => b[1] - a[1]).slice(0, MENTION_CAP).map(([u]) => u);
  return { createdUrls: created, mentionedUrls };
}

async function grep(args: string[]): Promise<string> {
  try {
    return (await run('grep', args, { timeout: 30_000, maxBuffer: 64 * 1024 * 1024 })).stdout;
  } catch (e) {
    const err = e as { code?: number; stdout?: string };
    if (err.code === 1) return '';
    throw e;
  }
}

const lists = new Map<string, { key: string; value: { createdUrls: string[]; mentionedUrls: string[] } }>();
const hydrated = new Map<string, { at: number; key: string; prs: PrSummary[] }>();

async function readLists(sessionId: string, path: string): Promise<{ createdUrls: string[]; mentionedUrls: string[] }> {
  let st;
  try { st = await stat(path); } catch { return { createdUrls: [], mentionedUrls: [] }; }
  const key = `${st.mtimeMs}:${st.size}`;
  const hit = lists.get(sessionId);
  if (hit?.key === key) return hit.value;
  const [links, urls] = await Promise.all([
    grep(['-hF', '"type":"pr-link"', '--', path]),
    grep(['-hoE', PR_ANY_RE, '--', path]),
  ]);
  const value = urlListsFrom(links, urls);
  remember(lists, sessionId, { key, value });
  return value;
}

// One PR the login cannot read (an org behind SSO, a deleted repo) makes `gh` exit
// non-zero for the whole batch while still printing the PRs it could read: keep
// those, and keep the batches that already answered.
async function batch(query: string, vars: Record<string, string>): Promise<{ data?: Record<string, unknown>; error?: string }> {
  try {
    return (await graphql(query, vars)) as { data?: Record<string, unknown> };
  } catch (e) {
    try {
      const partial = JSON.parse((e as { stdout?: string }).stdout ?? '') as { data?: Record<string, unknown> };
      if (partial.data) return { data: partial.data };
    } catch { /* no usable output: a real failure */ }
    return { error: ghError(e) };
  }
}

const REPO_TIMEOUT_MS = 8_000;
const REPO_CONCURRENCY = 4;
// Every live gh counts, stragglers included: one box answers all panels and tabs, and
// a gh that outlives its repo timeout keeps its slot until it exits.
const GH_SLOTS = 4;
let slotsFree = GH_SLOTS;
const slotWaiters: (() => void)[] = [];
const takeSlot = (): Promise<() => void> => new Promise((resolve) => {
  const grant = () => {
    slotsFree--;
    let freed = false;
    resolve(() => { if (freed) return; freed = true; slotsFree++; slotWaiters.shift()?.(); });
  };
  if (slotsFree > 0) grant(); else slotWaiters.push(grant);
});
export const ghSlotsFree = (): number => slotsFree;

export interface HydrateOptions { repoTimeoutMs?: number; concurrency?: number }
export interface HydrateProgress { prs: PrSummary[]; error?: string; loadingRepos: string[] }

const repoOf = (url: string): string => PR_URL_RE.exec(url)?.[1] ?? url;

async function fetchRepoChunks(urls: string[], sessions: ReadonlyMap<string, string>, into: Map<string, PrSummary>): Promise<string | undefined> {
  let error: string | undefined;
  for (let i = 0; i < urls.length; i += CHUNK) {
    const chunk = urls.slice(i, i + CHUNK);
    const decl = chunk.map((_, j) => `$u${j}: URI!`).join(', ');
    const body = chunk.map((_, j) => `p${j}: resource(url: $u${j}) { ... on PullRequest { ${LIST_FIELDS} files(first: 100) { totalCount nodes { path } } } }`).join('\n');
    const vars: Record<string, string> = {};
    chunk.forEach((u, j) => { vars[`u${j}`] = u; });
    const raw = await batch(`query(${decl}) {\n${body}\n}`, vars);
    if (raw.error) error = raw.error;
    chunk.forEach((u, j) => {
      const pr = prFromNode(raw.data?.[`p${j}`], sessions);
      if (pr) into.set(u, pr);
    });
  }
  return error;
}

// Repos run in parallel (capped: the box has little RAM). A repo that outlives its
// timeout stops blocking the answer but keeps running: its PRs arrive through `onPart`
// and `settled` resolves once every straggler is done.
async function hydrate(urls: string[], onPart?: (p: HydrateProgress) => void, opts: HydrateOptions = {}): Promise<{ prs: PrSummary[]; error?: string; settled: Promise<{ prs: PrSummary[]; error?: string }> }> {
  const timeoutMs = opts.repoTimeoutMs ?? REPO_TIMEOUT_MS;
  const sessions = peekPrSessions(CONFIG.projectsDir);
  const byUrl = new Map<string, PrSummary>();
  const byRepo = new Map<string, string[]>();
  for (const u of urls) { const r = repoOf(u); byRepo.set(r, [...(byRepo.get(r) ?? []), u]); }
  const loading = new Set(byRepo.keys());
  const errors = new Map<string, string>();
  const ordered = () => urls.map((u) => byUrl.get(u)).filter((p): p is PrSummary => !!p);
  const firstError = () => [...errors.values()][0];
  const emit = () => { if (byUrl.size) onPart?.({ prs: ordered(), error: firstError(), loadingRepos: [...loading] }); };
  const stragglers: Promise<void>[] = [];

  const runRepo = async (repo: string): Promise<void> => {
    const release = await takeSlot();
    const job = fetchRepoChunks(byRepo.get(repo) ?? [], sessions, byUrl).finally(release).then((err) => {
      loading.delete(repo);
      if (err) errors.set(repo, err); else errors.delete(repo);
      emit();
    }, (e) => { loading.delete(repo); errors.set(repo, ghError(e)); });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((res) => { timer = setTimeout(() => res('late'), timeoutMs); });
    const outcome = await Promise.race([job.then(() => 'done' as const), late]);
    clearTimeout(timer);
    if (outcome === 'late') {
      errors.set(repo, `${repo}: o GitHub demorou demais`);
      stragglers.push(job);
    }
  };

  const queue = [...byRepo.keys()];
  const worker = async () => { for (let r = queue.shift(); r !== undefined; r = queue.shift()) await runRepo(r); };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? REPO_CONCURRENCY, queue.length) }, worker));
  const prs = ordered();
  const error = firstError();
  const settled = Promise.all(stragglers).then(() => ({ prs: ordered(), error: firstError() }));
  return { prs, error, settled };
}

// A merge changes what every hydrated list should say; the next ask re-reads GitHub.
export function clearSessionPrsCache(): void { hydrated.clear(); }

const CACHE_MAX = 60;
function remember<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > CACHE_MAX) map.delete(map.keys().next().value as string);
}

export async function getSessionPrs(sessionId: string, wantPrs: boolean, onPart?: (s: SessionPrs) => void, opts?: HydrateOptions): Promise<SessionPrs> {
  const path = sessionPath(sessionId);
  if (!path) return { sessionId, createdUrls: [], mentionedUrls: [], error: 'sessão inválida' };
  const { createdUrls, mentionedUrls } = await readLists(sessionId, path);
  const out: SessionPrs = { sessionId, createdUrls, mentionedUrls };
  const urls = [...createdUrls, ...mentionedUrls];
  if (!wantPrs || !urls.length) return out;
  const key = urls.join('\n');
  const hit = hydrated.get(sessionId);
  if (hit && hit.key === key && Date.now() - hit.at < HYDRATE_TTL_MS) return { ...out, prs: hit.prs };
  const { prs, error, settled } = await hydrate(urls, onPart && ((p) => onPart({ ...out, prs: p.prs, error: p.error, loadingRepos: p.loadingRepos })), opts);
  void settled.then((all) => {
    if (all.error) return;
    remember(hydrated, sessionId, { at: Date.now(), key, prs: all.prs });
    if (all.prs.length !== prs.length) onPart?.({ ...out, prs: all.prs });
  });
  if (!prs.length && error) return { ...out, error };
  return { ...out, prs, error };
}
