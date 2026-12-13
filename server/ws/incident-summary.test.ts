import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readIncidentSummary, summarizeIncidents } from './incident-summary';
import { authorize } from './authz';
import { isRootOnly } from '../../shared/root-frames';

const NOW = Date.parse('2026-12-13T12:00:00.000Z');
const row = (hoursAgo: number, kind: string, sessionKey: string) =>
  JSON.stringify({ ts: new Date(NOW - hoursAgo * 3600_000).toISOString(), kind, sessionKey, detail: 'SECRET' });

describe('summarizeIncidents', () => {
  it('counts per kind and window, never carrying detail', () => {
    const out = summarizeIncidents([
      row(1, 'ctx-hard', 'a'), row(2, 'ctx-hard', 'a'), row(48, 'ctx-hard', 'b'), row(24 * 9, 'ctx-hard', 'c'),
      row(3, 'file-lock-timeout', '-'), 'garbage', 'null',
    ].join('\n'), NOW);
    expect(out.groups[0]).toEqual({ kind: 'ctx-hard', count24h: 2, count7d: 3, sessions7d: 2, lastAt: new Date(NOW - 3600_000).toISOString() });
    expect(out.groups[1].sessions7d).toBe(0);
    expect(out.since).toBe(new Date(NOW - 24 * 9 * 3600_000).toISOString());
    expect(JSON.stringify(out)).not.toContain('SECRET');
  });

  it('treats a missing file as empty and another read failure as an error', async () => {
    expect(await readIncidentSummary('/nonexistent/incidents.jsonl')).toMatchObject({ since: null, groups: [] });
    expect((await readIncidentSummary('/')).error).toBe(true);
  });

  it('reports only whether the triager has a key', async () => {
    const creds = join(mkdtempSync(join(tmpdir(), 'creds-')), 'credentials');
    vi.stubEnv('COCKPIT_ANTHROPIC_CREDENTIALS', creds);
    expect((await readIncidentSummary('/nonexistent')).triagerKey).toBe(false);
    writeFileSync(creds, 'ANTHROPIC_API_KEY=\n');
    expect((await readIncidentSummary('/nonexistent')).triagerKey).toBe(false);
    writeFileSync(creds, 'ANTHROPIC_API_KEY=k-test\n');
    const out = await readIncidentSummary('/nonexistent');
    expect(out.triagerKey).toBe(true);
    expect(JSON.stringify(out)).not.toContain('k-test');
    vi.unstubAllEnvs();
  });

  it('is served to the box owner only', () => {
    expect(isRootOnly('incidents-get')).toBe(true);
    expect(authorize('admin', 'incidents-get', true)).toBe(true);
    expect(authorize('admin', 'incidents-get')).toBe(false);
    expect(authorize('student', 'incidents-get', false, true)).toBe(false);
  });
});
