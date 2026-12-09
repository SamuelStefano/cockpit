import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionPrs } from '../../shared/prs';

const dir = mkdtempSync(join(tmpdir(), 'session-prs-bench-'));
const file = join(dir, 'sess.jsonl');

vi.mock('./pr-sessions', () => ({ indexPrSessions: vi.fn(async () => new Map<string, string>()), peekPrSessions: () => new Map<string, string>() }));
vi.mock('../sessions/records', () => ({ sessionPath: () => file }));

import { setGhForTest } from './prs';
import { clearSessionPrsCache, getSessionPrs } from './session-prs';

const LATENCY_MS: Record<string, number> = { r1: 400, r2: 900, r3: 1800, r4: 3000, r5: 6000, r6: 15_000 };
const url = (repo: string, n: number) => `https://github.com/o/${repo}/pull/${n}`;

// A batch call costs as much as its slowest repo, like a real GraphQL call that
// resolves PRs across repos.
let ghStart = -1;

function fakeGh(): (args: string[]) => Promise<string> {
  return async (args) => {
    if (ghStart < 0) ghStart = Date.now();
    const urls = args.filter((a) => /^u\d+=https:/.test(a)).map((a) => a.slice(a.indexOf('=') + 1));
    const latency = Math.max(...urls.map((u) => LATENCY_MS[u.split('/')[4] ?? ''] ?? 0));
    await new Promise((r) => setTimeout(r, latency));
    const data: Record<string, unknown> = {};
    urls.forEach((u, i) => {
      const [repo, , n] = u.split('/').slice(4);
      data[`p${i}`] = { url: u, number: Number(n), state: 'OPEN', repository: { nameWithOwner: `o/${repo}` } };
    });
    return JSON.stringify({ data });
  };
}

async function measure(): Promise<{ firstMs: number; totalMs: number; frames: SessionPrs[]; final: SessionPrs }> {
  let firstMs = -1;
  const frames: SessionPrs[] = [];
  let done = false;
  const final = getSessionPrs('bench', true, (s) => { frames.push(s); if (firstMs < 0 && s.prs?.length) firstMs = Date.now() - (ghStart < 0 ? Date.now() : ghStart); }).then((r) => { done = true; return r; });
  for (let i = 0; i < 1000 && !done; i++) await vi.advanceTimersByTimeAsync(50);
  const r = await final;
  const totalMs = ghStart < 0 ? 0 : Date.now() - ghStart;
  if (firstMs < 0 && r.prs?.length) firstMs = totalMs;
  return { firstMs, totalMs, frames, final: r };
}

describe('session PR list latency (virtual clock)', () => {
  beforeEach(async () => {
    const urls = Object.keys(LATENCY_MS).flatMap((r) => [url(r, 1), url(r, 2)]);
    writeFileSync(file, urls.map((u, i) => JSON.stringify({ type: 'pr-link', prUrl: u, i })).join('\n') + '\n');
    await getSessionPrs('bench', false);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    clearSessionPrsCache();
    ghStart = -1;
    setGhForTest(fakeGh());
  });
  afterEach(() => { vi.useRealTimers(); setGhForTest(null); });

  it('shows the first PRs long before the slowest repo answers', async () => {
    const cold = await measure();
    await vi.advanceTimersByTimeAsync(20_000);
    ghStart = -1;
    const warm = await measure();
    process.stderr.write(`[bench] cold: first PR ${cold.firstMs} ms, answered ${cold.totalMs} ms | warm server cache: first PR ${warm.firstMs} ms\n`);
    expect(cold.firstMs).toBeLessThan(2_000);
    expect(cold.totalMs).toBeLessThan(10_000);
    expect(cold.final.prs?.length).toBeGreaterThanOrEqual(10);
    expect(warm.firstMs).toBeLessThan(500);
  });

  it('delivers the slow repo later without blocking the answer', async () => {
    const cold = await measure();
    expect(cold.final.prs?.some((p) => p.repo === 'o/r6')).toBe(false);
    expect(cold.final.error).toContain('o/r6');
    await vi.advanceTimersByTimeAsync(10_000);
    const late = cold.frames.at(-1);
    expect(late?.prs?.some((p) => p.repo === 'o/r6')).toBe(true);
    expect(late?.error).toBeUndefined();
  });
});

describe('live gh cap', () => {
  const REPOS = Array.from({ length: 10 }, (_, i) => `s${i}`);
  let live = 0;
  let peak = 0;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    clearSessionPrsCache();
    live = 0; peak = 0;
    const urls = REPOS.map((r) => url(r, 1));
    writeFileSync(file, urls.map((u, i) => JSON.stringify({ type: 'pr-link', prUrl: u, i })).join('\n') + '\n');
    setGhForTest(async (args) => {
      live++; peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 12_000));
      live--;
      const urlsIn = args.filter((a) => /^u\d+=https:/.test(a)).map((a) => a.slice(a.indexOf('=') + 1));
      const data: Record<string, unknown> = {};
      urlsIn.forEach((u, i) => { const [repo, , n] = u.split('/').slice(4); data[`p${i}`] = { url: u, number: Number(n), state: 'OPEN', repository: { nameWithOwner: `o/${repo}` } }; });
      return JSON.stringify({ data });
    });
  });
  afterEach(() => { vi.useRealTimers(); setGhForTest(null); });

  it('never has more than 4 gh alive, stragglers past their timeout included', async () => {
    let done = false;
    const run = getSessionPrs('bench', true).then(() => { done = true; });
    for (let i = 0; i < 2000 && !done; i++) await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(60_000);
    await run;
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(0);
  });
});
