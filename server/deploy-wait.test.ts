import { describe, it, expect, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDeployWait } from './deploy-wait';

const root = mkdtempSync(join(tmpdir(), 'deploy-wait-'));
const repo = join(root, 'repo');
const home = join(root, 'home');
mkdirSync(join(repo, 'scripts'), { recursive: true });
mkdirSync(join(home, '.cockpit'), { recursive: true });
mkdirSync(join(home, '.claude', 'sessions'), { recursive: true });
const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a]).toString().trim();
git('init', '-q', '-b', 'main');
git('commit', '-q', '--allow-empty', '-m', 'feat: nova');
const head = git('rev-parse', 'HEAD');
const put = (path: string, body: string) => writeFileSync(join(home, path), body);
const busy = (body: string) => writeFileSync(join(repo, 'scripts', 'box-busy.sh'), body);
const read = () => readDeployWait({ repo, home });
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('readDeployWait', () => {
  it('is null without a stamp or with main already running', async () => {
    expect(await read()).toBeNull();
    put('.cockpit/running-commit', head);
    expect(await read()).toBeNull();
  });

  it('lists conversations by id only, one row each', async () => {
    put('.cockpit/running-commit', 'old');
    put('.cockpit/deploy-wait', 'old 1000 0');
    put('.claude/sessions/11.json', JSON.stringify({ sessionId: 's1', cwd: '/secret' }));
    put('queue.json', JSON.stringify({ s1: [{ prompt: 'secreto' }], s2: [{ prompt: 'secreto' }], 'new-1': [] }));
    busy(`printf 'claude -p pid 11\\nclaude -p pid 12\\n%s\\n' "$HOME/queue.json"`);
    const wait = await read();
    expect(wait).toEqual({
      commit: head.slice(0, 8), subject: 'feat: nova', since: 1_000_000,
      turns: [{ sessionId: 's1' }, {}, { sessionId: 's2', queued: true }, { queued: true }],
    });
    expect(JSON.stringify(wait)).not.toContain('secret');
  });

  it('drops a clock kept for another version and reports a broken check', async () => {
    put('.cockpit/deploy-wait', 'other 1000 0');
    busy('exit 2');
    expect(await read()).toEqual({ commit: head.slice(0, 8), subject: 'feat: nova', turns: [], checkFailed: true });
  });
});
