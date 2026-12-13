import { randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import type { Cron } from '../shared/protocol';
import { nextRunAt, isDue, midnightInTz, keptHeldDue, RETRY_DELAY_MS, RETRY_MAX, CRON_HISTORY_MAX, type CronFireOutcome, type CronRun } from '../shared/cron-schedule';
import { withFileLockAsync } from './ws/file-lock';
import { isDeployHeld } from './deploy-hold';

export { nextRunAt, isDue };

// Crons do Deck: dispara prompts agendados (turnos autônomos). Persistidos em
// ~/.cockpit/crons.json. Schedule minimalista: intervalo (a cada N min), diário
// (minuto do dia, hora local do servidor) ou uma vez. A matemática de agendamento é pura
// (recebe `now`) pra ser testável; o I/O é separado.
// Path lido em runtime (não no load) pra ser testável via COCKPIT_CRONS.
function cronsFile(): string {
  return process.env.COCKPIT_CRONS ?? join(homedir(), '.cockpit', 'crons.json');
}

export async function getCrons(): Promise<Cron[]> {
  try { const j = JSON.parse(await readFile(cronsFile(), 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; }
}
async function writeCrons(list: Cron[]): Promise<void> {
  const file = cronsFile();
  await mkdir(dirname(file), { recursive: true });
  // Atômico: escreve no .tmp e renomeia — um crash no meio do write não corrompe
  // o crons.json. Tmp name per process + random: two processes write this file
  // (the index's scheduler, the agent's cron-save from the browser), and a shared
  // `.tmp` let one rename the other's half-written file into place — a torn
  // crons.json reads as [] and the next save wipes every cron.
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(list, null, 2) + '\n', 'utf8');
  await rename(tmp, file);
}

// Mutex de escrita: saveCron/deleteCron/markRan fazem read-modify-write no MESMO
// arquivo; sem serialização, uma escrita da UI e o markRan do scheduler se
// atropelavam (lost update). Encadeia todas as mutações numa fila única.
let writeChain: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  // The chain orders this process; the file lock orders it against the other one.
  // Without it markRan (index) and a cron-save (agent) could each read the old
  // list: a lost lastRun re-fires the same cron on the next tick.
  const locked = () => withFileLockAsync(cronsFile(), fn);
  const next = writeChain.then(locked, locked);
  writeChain = next.catch(() => {});
  return next;
}

export function saveCron(c: Cron): Promise<Cron[]> {
  return serialize(async () => {
    const all = await getCrons();
    const i = all.findIndex((x) => x.id === c.id);
    // lastRun and createdAt are the server's: the browser's list is only fetched on
    // mount, so an edit (or pause/resume) after a fire carried the old lastRun back
    // and isDue turned true again — a second autonomous turn within 30s.
    const { retryAt: _a, retryCount: _b, lastFire: _c, heldDueAt: _d, history: _e, ...fresh } = c;
    const old = i >= 0 ? all[i] : undefined;
    if (old) all[i] = { ...fresh, lastRun: old.lastRun, createdAt: old.createdAt, retryAt: old.retryAt, retryCount: old.retryCount, lastFire: old.lastFire, history: old.history, heldDueAt: keptHeldDue(old, fresh) };
    else all.push(fresh);
    await writeCrons(all);
    return all;
  });
}
export function deleteCron(id: string): Promise<Cron[]> {
  return serialize(async () => {
    const all = (await getCrons()).filter((x) => x.id !== id);
    await writeCrons(all);
    return all;
  });
}
export function markRan(id: string, now: number): Promise<unknown> {
  return serialize(async () => {
    const all = await getCrons();
    const c = all.find((x) => x.id === id);
    if (!c) return;
    c.lastRun = now;
    delete c.retryAt;
    delete c.heldDueAt;
    // "uma vez" se auto-pausa ao disparar: fica no histórico sem contar como ativo
    // nem exibir uma próxima execução que já passou.
    if (c.schedule.kind === 'once') c.enabled = false;
    await writeCrons(all);
  });
}

// Records how the fire went. A fire that never started (bot busy, blocked, removed)
// is retried one hour later, up to RETRY_MAX times, only for crons that opted in.
export function recordFire(id: string, outcome: CronFireOutcome, now: number): Promise<unknown> {
  return serialize(async () => {
    const all = await getCrons();
    const c = all.find((x) => x.id === id);
    if (!c) return;
    c.lastFire = outcome;
    if (outcome === 'started') {
      delete c.retryAt;
      delete c.retryCount;
    } else if (c.retry && outcome !== 'bot-gone' && (c.retryCount ?? 0) < RETRY_MAX) {
      c.retryCount = (c.retryCount ?? 0) + 1;
      c.retryAt = now + RETRY_DELAY_MS;
    } else {
      delete c.retryAt;
    }
    await writeCrons(all);
  });
}

export function noteCronRun(id: string, run: CronRun): Promise<unknown> {
  return serialize(async () => {
    const all = await getCrons();
    const c = all.find((x) => x.id === id);
    if (!c) return;
    c.lastFire = run.outcome;
    c.history = [...(c.history ?? []), run].slice(-CRON_HISTORY_MAX);
    await writeCrons(all);
  });
}

// A deleted bot's routines stay listed but paused: they can no longer fire, and the
// card still shows what the bot used to do until someone deletes it.
export function pauseBotRoutines(botId: string): Promise<Cron[] | null> {
  return serialize(async () => {
    const all = await getCrons();
    const hit = all.filter((c) => c.botId === botId && c.enabled);
    if (!hit.length) return null;
    for (const c of hit) {
      c.enabled = false;
      delete c.heldDueAt;
    }
    await writeCrons(all);
    return all;
  });
}

// Manual "run now": records lastRun so the card shows it ran and an interval
// restarts its countdown. A one-shot is left alone, since marking it would pause
// it and drop the run still scheduled for later.
export function runCronNow(id: string, fire: (c: Cron) => unknown, now = Date.now()): Promise<Cron[] | null> {
  return serialize(async () => {
    const all = await getCrons();
    const c = all.find((x) => x.id === id);
    if (!c) return null;
    if (c.schedule.kind !== 'once') {
      c.lastRun = now;
      await writeCrons(all);
    }
    try { fire(c); } catch { /* the list is already persisted */ }
    return all;
  });
}

// Loop do agendador: a cada CHECK_MS varre os crons e dispara os vencidos via o
// callback `fire` (a camada WS chama startRun). Marca lastRun ao disparar pra não
// repetir. Roda SÓ no backend (onde vivem startRun/threads), nunca no agente-relay,
// pra não duplicar disparos.
const CHECK_MS = 30_000;
let ticking = false;
// During a deploy hold the tick fires nothing and sets no lastRun: the crons stay due
// on disk (a restart keeps them) and the first tick after the release fires each one
// once, oldest due first. A cron due several times meanwhile still fires once.
export function dueCrons(list: Cron[], now: number): Cron[] {
  // Asked from the last run, nextRunAt is the slot that made the cron due.
  const dueAt = (c: Cron) => Math.min(c.heldDueAt ?? Infinity, nextRunAt(c, c.lastRun ?? c.createdAt));
  return list.filter((c) => isDue(c, now)).sort((a, b) => dueAt(a) - dueAt(b));
}

// A held tick writes down the daily slots that came due (heldDueAt, on disk, so the
// restart keeps it). Without it a 23:55 cron held until 00:04 read "today's" slot as
// still ahead and silently skipped a day. Interval and one-shot crons stay due anyway.
export function carryHeldDue(now: number): Promise<unknown> {
  return serialize(async () => {
    const all = await getCrons();
    let changed = false;
    for (const c of all) {
      if (c.schedule.kind !== 'daily' || !isDue({ ...c, heldDueAt: undefined, retryAt: undefined }, now)) continue;
      const slot = midnightInTz(now) + Math.max(0, Math.min(1439, c.schedule.atMinute ?? 540)) * 60_000;
      if (c.heldDueAt === slot) continue;
      c.heldDueAt = slot;
      changed = true;
    }
    if (changed) await writeCrons(all);
  });
}

export function startCronLoop(fire: (c: Cron) => unknown, held: () => boolean = isDeployHeld): void {
  const tick = async () => {
    if (ticking) return; // sem overlap entre ticks
    ticking = true;
    if (held()) {
      try { await carryHeldDue(Date.now()); } catch { /* next held tick tries again */ } finally { ticking = false; }
      return;
    }
    try {
      const now = Date.now();
      const due = dueCrons(await getCrons(), now);
      for (const c of due) {
        // markRan ANTES de disparar: uma varredura concorrente já vê o cron como
        // rodado (não dispara em dobro). best-effort no fire.
        await markRan(c.id, now);
        try {
          const outcome = await fire(c);
          if (typeof outcome === 'string') await recordFire(c.id, outcome as CronFireOutcome, now);
        } catch { /* não trava os outros */ }
      }
    } catch { /* leitura falhou: tenta no próximo tick */ } finally { ticking = false; }
  };
  // setTimeout encadeado (re-arma só após a tick resolver) em vez de setInterval —
  // garante que ticks nunca se sobreponham mesmo se um fire/IO demorar.
  const loop = () => { void tick().finally(() => { setTimeout(loop, CHECK_MS).unref(); }); };
  setTimeout(loop, CHECK_MS).unref();
}
