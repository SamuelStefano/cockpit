import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { BLOCKER_ID_RE, BLOCKER_LIMITS, cleanBlockerField, type Blocker } from '../../shared/blockers';
import { withFileLock } from '../ws/file-lock';

export function blockersFile(): string {
  return process.env.COCKPIT_BLOCKERS ?? join(homedir(), '.cockpit', 'blockers.json');
}

export function writePrivateJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, file);
}

export class CorruptedStateError extends Error {
  constructor() { super('state file corrupted'); }
}

export function readJson(file: string): unknown {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error('state file unreadable');
  }
  try { return JSON.parse(raw); } catch { throw new CorruptedStateError(); }
}

function coerce(raw: unknown): Blocker | null {
  const o = raw as Partial<Blocker> | null;
  const owner = cleanBlockerField(o?.owner, BLOCKER_LIMITS.owner);
  const text = cleanBlockerField(o?.text, BLOCKER_LIMITS.text);
  if (!o || typeof o.id !== 'string' || !BLOCKER_ID_RE.test(o.id) || typeof o.at !== 'number' || !owner || !text) return null;
  return { id: o.id, owner, text, at: o.at };
}

export function readBlockers(): Blocker[] {
  const j = readJson(blockersFile());
  if (j === undefined) return [];
  if (!Array.isArray(j)) throw new CorruptedStateError();
  return j.map(coerce).filter((b): b is Blocker => !!b).slice(0, BLOCKER_LIMITS.items);
}

function recoverBlockers(now: number): { list: Blocker[]; backup?: string } {
  try {
    return { list: readBlockers() };
  } catch (e) {
    if (!(e instanceof CorruptedStateError)) throw e;
    const backup = `${blockersFile()}.corrupt-${now}`;
    renameSync(blockersFile(), backup);
    const id = randomBytes(6).toString('hex');
    const text = `A lista de bloqueios estava corrompida e recomeçou vazia. Confira o arquivo ${basename(backup)} e feche com: deckctl blocker done ${id}`;
    const notice: Blocker = { id, owner: 'Deck', text, at: now };
    writePrivateJson(blockersFile(), [notice]);
    return { list: [notice], backup };
  }
}

export function addBlocker(input: { owner: unknown; text: unknown }, now = Date.now()): { blocker: Blocker; created: boolean; backup?: string } {
  const owner = cleanBlockerField(input.owner, BLOCKER_LIMITS.owner);
  const text = cleanBlockerField(input.text, BLOCKER_LIMITS.text);
  if (!owner) throw new Error(`owner is required (up to ${BLOCKER_LIMITS.owner} characters)`);
  if (!text) throw new Error(`text is required (up to ${BLOCKER_LIMITS.text} characters)`);
  return withFileLock(blockersFile(), () => {
    const { list, backup } = recoverBlockers(now);
    const recovered = backup ? { backup } : {};
    const same = list.find((b) => b.owner === owner && b.text === text);
    if (same) return { blocker: same, created: false, ...recovered };
    if (list.length >= BLOCKER_LIMITS.items) throw new Error(`too many open blockers (max ${BLOCKER_LIMITS.items}): close one first`);
    const blocker: Blocker = { id: randomBytes(6).toString('hex'), owner, text, at: now };
    writePrivateJson(blockersFile(), [...list, blocker]);
    return { blocker, created: true, ...recovered };
  });
}

export function closeBlocker(id: unknown): void {
  if (typeof id !== 'string' || !BLOCKER_ID_RE.test(id)) throw new Error('invalid blocker id');
  withFileLock(blockersFile(), () => {
    const list = readBlockers();
    const rest = list.filter((b) => b.id !== id);
    if (rest.length === list.length) throw new Error('no open blocker with this id');
    writePrivateJson(blockersFile(), rest);
  });
}
