import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { IncidentGroup, IncidentSummary } from '../../shared/protocol';
import { INCIDENTS_PATH } from './incidents';

const DAY_MS = 24 * 3600 * 1000;

export function summarizeIncidents(jsonl: string, now = Date.now()): IncidentSummary {
  const groups = new Map<string, { count24h: number; count7d: number; sessions: Set<string>; last: number }>();
  let since = Infinity;
  for (const line of jsonl.split('\n')) {
    let row: { ts?: unknown; kind?: unknown; sessionKey?: unknown; sessionId?: unknown };
    try { row = JSON.parse(line) ?? {}; } catch { continue; }
    const at = typeof row.ts === 'string' ? Date.parse(row.ts) : NaN;
    if (Number.isNaN(at) || typeof row.kind !== 'string') continue;
    since = Math.min(since, at);
    const g = groups.get(row.kind) ?? { count24h: 0, count7d: 0, sessions: new Set<string>(), last: 0 };
    groups.set(row.kind, g);
    g.last = Math.max(g.last, at);
    if (now - at > 7 * DAY_MS) continue;
    g.count7d += 1;
    if (now - at <= DAY_MS) g.count24h += 1;
    const session = row.sessionId || row.sessionKey;
    // '-' marks incidents that belong to no session.
    if (typeof session === 'string' && session !== '-') g.sessions.add(session);
  }
  const list: IncidentGroup[] = [...groups].map(([kind, g]) => ({
    kind, count24h: g.count24h, count7d: g.count7d, sessions7d: g.sessions.size, lastAt: new Date(g.last).toISOString(),
  }));
  list.sort((a, b) => b.count24h - a.count24h || b.count7d - a.count7d || b.lastAt.localeCompare(a.lastAt));
  return { since: since === Infinity ? null : new Date(since).toISOString(), groups: list };
}

// Same file and line format scripts/incident-ai.sh reads its key from.
async function hasTriagerKey(): Promise<boolean> {
  const creds = process.env.COCKPIT_ANTHROPIC_CREDENTIALS || join(homedir(), '.config', 'anthropic', 'credentials');
  try { return /^ANTHROPIC_API_KEY=./m.test(await readFile(creds, 'utf8')); } catch { return false; }
}

export async function readIncidentSummary(path = INCIDENTS_PATH): Promise<IncidentSummary> {
  return { ...await readGroups(path), triagerKey: await hasTriagerKey() };
}

async function readGroups(path: string): Promise<IncidentSummary> {
  try {
    return summarizeIncidents(await readFile(path, 'utf8'));
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
    return { since: null, groups: [], ...(missing ? {} : { error: true }) };
  }
}
