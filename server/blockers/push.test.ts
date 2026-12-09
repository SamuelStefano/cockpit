import { createPublicKey, verify } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLOCKER_LIMITS } from '../../shared/blockers';
import { addSubscription, pushKeysFile, pushPublicKey, readSubscriptions, sendBlockerPush, validPushEndpoint, vapidAuthorization } from './push';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'push-'));
  process.env.COCKPIT_PUSH_KEYS = join(dir, 'keys.json');
  process.env.COCKPIT_PUSH_SUBS = join(dir, 'subs.json');
});
afterEach(() => { delete process.env.COCKPIT_PUSH_KEYS; delete process.env.COCKPIT_PUSH_SUBS; rmSync(dir, { recursive: true, force: true }); });

const endpoint = (n: number | string) => `https://fcm.googleapis.com/fcm/send/${n}`;

describe('web push', () => {
  it('only accepts the browser vendors push services', () => {
    expect(validPushEndpoint(endpoint(1))).toBe(true);
    expect(validPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.dev/x', 'https://fcm.googleapis.com.evil.dev/x', 'https://fcm.googleapis.com:8443/x', 'https://u:p@fcm.googleapis.com/x', 5]) {
      expect(validPushEndpoint(bad)).toBe(false);
    }
    expect(() => addSubscription('https://evil.dev/x')).toThrow();
  });

  it('keeps a stable key pair in a private file and signs a verifiable VAPID token', () => {
    const key = pushPublicKey();
    expect(pushPublicKey()).toBe(key);
    if (process.platform !== 'win32') expect(statSync(pushKeysFile()).mode & 0o777).toBe(0o600);
    const m = vapidAuthorization(endpoint(1), 1_000_000).match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
    expect(m[4]).toBe(key);
    expect(JSON.parse(Buffer.from(m[2], 'base64url').toString())).toMatchObject({ aud: 'https://fcm.googleapis.com', exp: 1000 + 43200 });
    const point = Buffer.from(key, 'base64url');
    const pub = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
    expect(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'))).toBe(true);
  });

  it('bounds subscriptions and does not duplicate them', () => {
    for (let i = 0; i < BLOCKER_LIMITS.subscriptions + 3; i++) addSubscription(endpoint(i));
    addSubscription(endpoint(5));
    expect(readSubscriptions()).toHaveLength(BLOCKER_LIMITS.subscriptions);
    expect(readSubscriptions().filter((e) => e === endpoint(5))).toHaveLength(1);
  });

  it('sends an empty push to each device and drops the gone ones', async () => {
    addSubscription(endpoint('ok'));
    addSubscription(endpoint('gone'));
    const fetcher = vi.fn(async (url: unknown, _init?: RequestInit) => new Response(null, { status: String(url).endsWith('gone') ? 410 : 201 }));
    expect(await sendBlockerPush(fetcher as unknown as typeof fetch)).toEqual({ sent: 1, failed: 1 });
    expect(fetcher.mock.calls.every(([, init]) => init?.body === undefined)).toBe(true);
    expect(readSubscriptions()).toEqual([endpoint('ok')]);
  });
});
