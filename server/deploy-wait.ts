import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { DeployWait, DeployWaitTurn } from '../shared/protocol';

// Read-only view of what scripts/deploy-when-idle.sh is waiting on. The busy turns
// come from the same scripts/box-busy.sh the watcher asks, so both agree. Only ids
// leave here: never a prompt, a cwd or a command line.
const run = promisify(execFile);
const REPO = fileURLToPath(new URL('..', import.meta.url));

export interface DeployWaitOptions { repo?: string; home?: string }

const text = (path: string) => readFile(path, 'utf8').then((s) => s.trim(), () => '');
const json = async (path: string): Promise<Record<string, unknown> | null> => {
  try { return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>; } catch { return null; }
};

async function turnsOf(line: string, home: string): Promise<DeployWaitTurn[]> {
  const pid = /^claude -p pid (\d+)$/.exec(line)?.[1];
  if (pid) {
    const id = (await json(join(home, '.claude', 'sessions', `${pid}.json`)))?.sessionId;
    return [typeof id === 'string' ? { sessionId: id } : {}];
  }
  // A pending-store file: its keys are the session keys with a queued message.
  if (!line.endsWith('.json')) return [];
  return Object.keys((await json(line)) ?? {}).map((key) => (key.startsWith('new-') ? { queued: true } : { sessionId: key, queued: true }));
}

export async function readDeployWait({ repo = REPO, home = homedir() }: DeployWaitOptions = {}): Promise<DeployWait | null> {
  const running = await text(join(home, '.cockpit', 'running-commit'));
  if (!running) return null;
  let head: string;
  let subject: string;
  try {
    // main, not HEAD: the shared checkout may sit on a triage branch meanwhile.
    const { stdout } = await run('git', ['-C', repo, 'log', '-1', '--format=%H%n%s', 'refs/heads/main', '--']);
    [head = '', subject = ''] = stdout.split('\n');
  } catch { return null; }
  if (!head || head === running) return null;

  const [from, since] = (await text(join(home, '.cockpit', 'deploy-wait'))).split(' ');
  const wait: DeployWait = { commit: head.slice(0, 8), subject, turns: [] };
  if (from === running && /^\d+$/.test(since ?? '')) wait.since = Number(since) * 1000;

  try {
    const { stdout } = await run('bash', [join(repo, 'scripts', 'box-busy.sh')], { env: { ...process.env, HOME: home }, timeout: 20_000 });
    const found = (await Promise.all(stdout.split('\n').map((l) => turnsOf(l.trim(), home)))).flat();
    // One row per conversation: a running turn wins over its own queued message.
    const seen = new Set<string>();
    wait.turns = found.sort((a, b) => Number(!!a.queued) - Number(!!b.queued))
      .filter((t) => !t.sessionId || (!seen.has(t.sessionId) && !!seen.add(t.sessionId)));
  } catch {
    wait.checkFailed = true;
  }
  return wait;
}
