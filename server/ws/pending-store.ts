import { readFileSync, readdirSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

// Disk mirror of the in-turn queue, one file per PROCESS (index and agent each
// hold their own queue). `<pid>-<starttime>.json`: the start time tells a live
// owner from a recycled pid. No file = empty queue; scripts/pending-live.sh
// relies on that to hold the deploy.
export const pendingDir = () => join(homedir(), '.cockpit', 'pending');

// Field 22 of /proc/<pid>/stat; '0' where there is no /proc.
function startTime(pid: number): string {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? '0';
  } catch { return '0'; }
}

export const ownerId = (pid = process.pid) => `${pid}-${startTime(pid)}`;

export function ownerAlive(owner: string): boolean {
  const [pid, start] = owner.split('-');
  try { process.kill(Number(pid), 0); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EPERM') return false; }
  return start === '0' || startTime(Number(pid)) === start;
}

export function writeQueueFile(path: string, data: unknown): void {
  // 0600: items carry the role/bypass they will run with.
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, path);
}

export function saveOwnQueue(queue: Map<string, unknown[]>): void {
  const path = join(pendingDir(), `${ownerId()}.json`);
  try {
    if (!queue.size) { try { unlinkSync(path); } catch { /* never written */ } return; }
    mkdirSync(pendingDir(), { recursive: true, mode: 0o700 });
    writeQueueFile(path, Object.fromEntries(queue));
  } catch (e) {
    // Called inside a child's onClose: the memory queue still works.
    console.error('[pending] persist failed:', (e as Error).message);
  }
}

// Every prompt waiting in any process's in-turn queue, claimed ones included.
export function queuedPrompts(): string[] {
  let names: string[];
  try { names = readdirSync(pendingDir()); } catch { return []; }
  return names.filter((n) => !n.endsWith('.tmp')).flatMap((n) => {
    try {
      const queues = Object.values(JSON.parse(readFileSync(join(pendingDir(), n), 'utf8')) as Record<string, { prompt?: unknown }[]>);
      return queues.flat().map((i) => String(i.prompt ?? ''));
    } catch { return []; }
  });
}

// Claims the queues of dead processes by rename, so two booting processes never
// both take one. A claim whose claimer died is claimable again.
export function claimDeadQueues(): string[] {
  let names: string[];
  try { names = readdirSync(pendingDir()); } catch { return []; }
  const out: string[] = [];
  for (const name of names) {
    const m = /^(\d+-\d+)\.json(?:\.claim-(\d+-\d+))?$/.exec(name);
    if (!m || ownerAlive(m[2] ?? m[1])) continue;
    const claimed = join(pendingDir(), `${m[1]}.json.claim-${ownerId()}`);
    try { renameSync(join(pendingDir(), name), claimed); out.push(claimed); }
    catch { /* the other process won */ }
  }
  return out;
}
