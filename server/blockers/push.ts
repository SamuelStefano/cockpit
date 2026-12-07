import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BLOCKER_LIMITS } from '../../shared/blockers';
import { withFileLock } from '../ws/file-lock';
import { readJson, writePrivateJson } from './store';

interface VapidKeys { publicKey: string; privateJwk: Record<string, string> }

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function pushKeysFile(): string {
  return process.env.COCKPIT_PUSH_KEYS ?? join(homedir(), '.cockpit', 'push-keys.json');
}

export function pushSubscriptionsFile(): string {
  return process.env.COCKPIT_PUSH_SUBS ?? join(homedir(), '.cockpit', 'push-subscriptions.json');
}

export function validPushEndpoint(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > BLOCKER_LIMITS.endpoint) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

function savedKeys(): VapidKeys | undefined {
  const saved = readJson(pushKeysFile()) as VapidKeys | undefined;
  return saved?.publicKey && saved.privateJwk ? saved : undefined;
}

function vapidKeys(): VapidKeys {
  return savedKeys() ?? withFileLock(pushKeysFile(), () => {
    const saved = savedKeys();
    if (saved) return saved;
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = privateKey.export({ format: 'jwk' }) as Record<string, string>;
    const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
    const keys = { publicKey: point.toString('base64url'), privateJwk: jwk };
    writePrivateJson(pushKeysFile(), keys);
    return keys;
  });
}

export function pushPublicKey(): string {
  return vapidKeys().publicKey;
}

export function vapidAuthorization(endpoint: string, now = Date.now()): string {
  const keys = vapidKeys();
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: process.env.COCKPIT_PUSH_SUBJECT ?? 'https://deck.devfellowship.com',
  })}`;
  const signature = sign('sha256', Buffer.from(body), { key: createPrivateKey({ key: keys.privateJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${body}.${signature.toString('base64url')}, k=${keys.publicKey}`;
}

export function readSubscriptions(): string[] {
  const j = readJson(pushSubscriptionsFile());
  return Array.isArray(j) ? j.filter(validPushEndpoint) : [];
}

function editSubscriptions(edit: (list: string[]) => string[]): void {
  withFileLock(pushSubscriptionsFile(), () => {
    writePrivateJson(pushSubscriptionsFile(), edit(readSubscriptions()).slice(-BLOCKER_LIMITS.subscriptions));
  });
}

export function addSubscription(endpoint: unknown): void {
  if (!validPushEndpoint(endpoint)) throw new Error('unsupported push endpoint');
  editSubscriptions((list) => [...list.filter((e) => e !== endpoint), endpoint]);
}

export async function sendBlockerPush(fetcher: typeof fetch = fetch): Promise<{ sent: number; failed: number }> {
  const results = await Promise.all(readSubscriptions().map(async (endpoint) => {
    try {
      const res = await fetcher(endpoint, {
        method: 'POST',
        headers: { Authorization: vapidAuthorization(endpoint), TTL: '86400', Urgency: 'high', 'Content-Length': '0' },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 404 || res.status === 410) editSubscriptions((list) => list.filter((e) => e !== endpoint));
      return res.ok;
    } catch {
      return false;
    }
  }));
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}
