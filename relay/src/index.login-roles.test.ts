import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { WebSocket } from 'ws';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { createRelay, type RelayStore } from './index';
import type { JwksFn } from './verify';

// Real signed tokens through the real identity path, one per kind of account.
const ISS = 'https://proj.supabase.co/auth/v1';
let jwks: JwksFn;
let sign: (sub: string, email: string) => Promise<string>;
let server: Server | null = null;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: 'ES256' }] }) as unknown as JwksFn;
  sign = (sub, email) => new SignJWT({ email, user_metadata: { email_verified: true } })
    .setProtectedHeader({ alg: 'ES256' }).setSubject(sub).setIssuer(ISS).setAudience('authenticated').setExpirationTime('1h').sign(privateKey);
});
beforeEach(() => { for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); server?.close(); server = null; });

async function roleOf(confirmed: Record<string, string>, sub: string, email: string): Promise<string> {
  const store = {
    isAdmin: async () => false,
    listBoxes: async () => [],
    confirmedEmail: async (id: string) => confirmed[id] ?? null,
  } as unknown as RelayStore;
  const relay = createRelay({ iss: ISS, jwksUrl: 'http://x', rootEmails: 'boss@dfl.com', store, jwksFactory: () => jwks });
  server = relay.server;
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws?token=${await sign(sub, email)}`);
  return new Promise((resolve, reject) => {
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw)) as { t: string; caps?: { role: string } };
      if (m.t === 'caps' && m.caps) { resolve(m.caps.role); ws.close(); }
    });
    ws.on('close', (code) => reject(new Error(`closed ${code}`)));
    ws.on('error', reject);
  });
}

describe('account deletion while the lookup fails', () => {
  it('still refuses the root account', async () => {
    const deleteAccount = vi.fn(async () => true);
    const store = { isAdmin: async () => false, deleteAccount, confirmedEmail: async () => { throw new Error('down'); } } as unknown as RelayStore;
    const relay = createRelay({ iss: ISS, jwksUrl: 'http://x', rootEmails: 'boss@dfl.com', store, jwksFactory: () => jwks });
    server = relay.server;
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/account/delete`, {
      method: 'POST', headers: { authorization: `Bearer ${await sign('owner', 'boss@dfl.com')}` },
    });
    expect(res.status).toBe(403);
    expect(deleteAccount).not.toHaveBeenCalled();
  });
});

describe('browser login roles', () => {
  const confirmed = { owner: 'boss@dfl.com', second: 'second@dfl.com' };

  it('the owner account stays root', async () => {
    expect(await roleOf(confirmed, 'owner', 'boss@dfl.com')).toBe('root');
  });

  it('the second account still gets in', async () => {
    expect(await roleOf(confirmed, 'second', 'second@dfl.com')).toBe('fellow');
  });

  it('a root e-mail the server never confirmed gets no root, whatever user_metadata says', async () => {
    expect(await roleOf(confirmed, 'intruder', 'boss@dfl.com')).toBe('fellow');
  });
});
