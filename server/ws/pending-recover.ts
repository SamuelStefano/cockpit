import { readFileSync, unlinkSync } from 'node:fs';
import { claimDeadQueues, writeQueueFile } from './pending-store';
import { framePrompt, type QueuedSend } from './pending';
import { addParked } from './parked';
import { runParams } from './threads';
import { recordIncident } from './incidents';

type Stored = Omit<QueuedSend, 'ws'>;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Boot: what a dead process still had queued goes to the parked queue (disk).
// Each item leaves the claimed file as soon as it is parked, and keeps its qid as
// the parked id, so a crash halfway never delivers it twice.
export function recoverPending(): number {
  let moved = 0;
  for (const file of claimDeadQueues()) {
    try {
      const queues = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Stored[]>;
      for (const [sessionKey, items] of Object.entries(queues)) {
        const left: Stored[] = [];
        queues[sessionKey] = left;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          const r = addParked(sessionKey, {
            ...runParams(it), prompt: framePrompt(it.merge, it.prompt),
            resumeId: it.resumeId ?? (UUID.test(sessionKey) ? sessionKey : undefined),
          }, it.qid);
          if ('reject' in r) {
            left.push(it);
            recordIncident({ kind: 'parked-migrate-reject', sessionKey, detail: r.reject });
          } else moved++;
          writeQueueFile(file, { ...queues, [sessionKey]: [...left, ...items.slice(i + 1)] });
        }
      }
      // Refused items stay in the claimed file: the next boot tries again.
      if (Object.values(queues).every((q) => !q.length)) unlinkSync(file);
    } catch (e) {
      recordIncident({ kind: 'run-error', sessionKey: 'pending-recover', detail: `${file}: ${(e as Error).message}`.slice(0, 400) });
    }
  }
  return moved;
}
