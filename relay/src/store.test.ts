import { TransientLookupError } from './verify';
import { describe, it, expect } from 'vitest';
import { supabaseStore } from './store';

function fakeFetch(routes: Record<string, { ok?: boolean; body?: unknown }>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const match = Object.keys(routes).find((k) => String(url).includes(k));
    const r = match ? routes[match] : { ok: true, body: [] };
    return { ok: r.ok ?? true, json: async () => r.body ?? [] } as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const CFG = { url: 'https://proj.supabase.co', serviceKey: 'svc' };

describe('supabaseStore.agentById', () => {
  it('returns account + pubkey for an active agent', async () => {
    const { impl, calls } = fakeFetch({
      '/agent?id=eq.': { body: [{ account_id: 'acc-1', public_key: 'PUB' }] },
    });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.agentById('ag-1')).toEqual({ accountId: 'acc-1', publicKey: 'PUB' });
    // scoped to non-revoked rows + sends the service key
    expect(calls[0].url).toContain('revoked_at=is.null');
    expect((calls[0].init?.headers as Record<string, string>).apikey).toBe('svc');
  });

  it('returns null when no active agent matches', async () => {
    const { impl } = fakeFetch({ '/agent': { body: [] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.agentById('ghost')).toBeNull();
  });

  it('url-encodes the agent id', async () => {
    const { impl, calls } = fakeFetch({ '/agent': { body: [] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    await store.agentById('a/b c');
    expect(calls[0].url).toContain('id=eq.a%2Fb%20c');
  });
});

describe('supabaseStore.isAdmin', () => {
  it('is true only when the row says so', async () => {
    const t = supabaseStore({ ...CFG, fetchImpl: fakeFetch({ '/account': { body: [{ is_admin: true }] } }).impl });
    expect(await t.isAdmin('acc-1')).toBe(true);
    const fa = supabaseStore({ ...CFG, fetchImpl: fakeFetch({ '/account': { body: [{ is_admin: false }] } }).impl });
    expect(await fa.isAdmin('acc-1')).toBe(false);
    const none = supabaseStore({ ...CFG, fetchImpl: fakeFetch({ '/account': { body: [] } }).impl });
    expect(await none.isAdmin('acc-1')).toBe(false);
  });
});

describe('supabaseStore.markAgentSeen', () => {
  it('PATCHes last_seen and swallows errors', async () => {
    const { impl, calls } = fakeFetch({ '/agent': { body: [] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    await store.markAgentSeen('ag-1');
    expect(calls[0].init?.method).toBe('PATCH');
    expect(String(calls[0].init?.body)).toContain('last_seen');
  });

  it('does not throw when fetch rejects', async () => {
    const impl = (async () => { throw new Error('network'); }) as unknown as typeof fetch;
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    await expect(store.markAgentSeen('ag-1')).resolves.toBeUndefined();
  });
});

describe('supabaseStore pairing', () => {
  it('createPairingCode posts a hash + TTL and returns plaintext once', async () => {
    const { impl, calls } = fakeFetch({ '/pairing_code': { ok: true, body: [] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    const { code, expiresAt } = await store.createPairingCode('acc-1', 'my vps');
    expect(typeof code).toBe('string');
    expect(code.length).toBeGreaterThan(8);
    // O browser precisa do prazo pra mostrar a contagem regressiva do código.
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.account_id).toBe('acc-1');
    expect(body.code_hash).toMatch(/^[0-9a-f]{64}$/);   // sha256 hex, NOT the plaintext
    expect(body.code_hash).not.toContain(code);
    expect(body.expires_at).toBeTruthy();
  });

  it('consumePairingCode returns the account on an atomic single-row update', async () => {
    const { impl, calls } = fakeFetch({ '/pairing_code': { body: [{ account_id: 'acc-1' }] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.consumePairingCode('CODE')).toBe('acc-1');
    expect(calls[0].init?.method).toBe('PATCH');
    expect(calls[0].url).toContain('used_at=is.null');     // single-use
    expect(calls[0].url).toContain('expires_at=gt.');       // not expired
  });

  it('consumePairingCode returns null when no row matched (used/expired/wrong)', async () => {
    const { impl } = fakeFetch({ '/pairing_code': { body: [] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.consumePairingCode('CODE')).toBeNull();
  });

  it('createAgent inserts and returns the new agentId', async () => {
    const { impl, calls } = fakeFetch({ '/agent': { body: [{ id: 'ag-new' }] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.createAgent('acc-1', 'PUBKEY', 'vps')).toBe('ag-new');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body).toMatchObject({ account_id: 'acc-1', public_key: 'PUBKEY', kind: 'vps' });
  });
});

describe('supabaseStore.agentById on a failing database', () => {
  it('throws instead of answering "unknown agent" (the agent would back off for minutes)', async () => {
    const { impl } = fakeFetch({ '/agent': { ok: false } });
    await expect(supabaseStore({ ...CFG, fetchImpl: impl }).agentById('ag-1')).rejects.toThrow();
  });
});

describe('supabaseStore boxes', () => {
  it('listBoxes reads only the account live vps boxes, oldest first', async () => {
    const { impl, calls } = fakeFetch({ '/agent?account_id=eq.': { body: [{ id: 'b1', label: null, last_seen: '2026-10-27T00:00:00Z' }] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.listBoxes('acc-1')).toEqual([{ id: 'b1', label: '', lastSeen: '2026-10-27T00:00:00Z' }]);
    expect(calls[0].url).toContain('account_id=eq.acc-1');
    expect(calls[0].url).toContain('kind=eq.vps');
    expect(calls[0].url).toContain('revoked_at=is.null');
    expect(calls[0].url).toContain('order=paired_at.asc');
  });

  it('listBoxes throws on a failed read instead of reporting zero boxes', async () => {
    const { impl } = fakeFetch({ '/agent': { ok: false } });
    await expect(supabaseStore({ ...CFG, fetchImpl: impl }).listBoxes('acc-1')).rejects.toThrow();
  });

  it('renameBox patches only the label, filtered by box AND account', async () => {
    const { impl, calls } = fakeFetch({ '/agent?id=eq.': { body: [{}] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.renameBox('acc-1', 'b1', 'pc')).toBe(true);
    expect(calls[0].url).toContain('id=eq.b1&account_id=eq.acc-1');
    expect(calls[0].init?.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ label: 'pc' });
  });

  it('revokeBox patches only revoked_at and is false when no row of the account matched', async () => {
    const { impl, calls } = fakeFetch({ '/agent?id=eq.': { body: [] } });
    const store = supabaseStore({ ...CFG, fetchImpl: impl });
    expect(await store.revokeBox('acc-1', 'other-account-box')).toBe(false);
    expect(calls[0].url).toContain('account_id=eq.acc-1');
    expect(Object.keys(JSON.parse(String(calls[0].init?.body)))).toEqual(['revoked_at']);
  });
});

describe('supabaseStore.deleteAccount', () => {
  const ID = '11111111-2222-3333-4444-555555555555';
  type Hit = { url: string; method?: string; body?: string };
  function routed(handler: (h: Hit) => { status: number; body?: unknown }) {
    const hits: Hit[] = [];
    const impl = (async (url: string, init?: RequestInit) => {
      const h = { url: String(url), method: init?.method, body: init?.body as string | undefined };
      hits.push(h);
      const r = handler(h);
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body ?? [] } as Response;
    }) as unknown as typeof fetch;
    return { impl, hits };
  }

  it('purges shares/<uid>/ objects, then deletes the auth user with the service key', async () => {
    let listed = 0;
    const { impl, hits } = routed((h) => {
      if (h.url.includes('/object/list/shares')) return { status: 200, body: listed++ === 0 ? [{ name: 'a', id: '1' }, { name: 'b', id: '2' }] : [] };
      return { status: 200 };
    });
    expect(await supabaseStore({ ...CFG, fetchImpl: impl }).deleteAccount!(ID)).toBe(true);
    const rm = hits.find((h) => h.method === 'DELETE' && h.url.endsWith('/storage/v1/object/shares'))!;
    expect(JSON.parse(rm.body!)).toEqual({ prefixes: [`${ID}/a`, `${ID}/b`] });
    expect(JSON.parse(hits[0].body!).prefix).toBe(`${ID}/`);
    const last = hits[hits.length - 1];
    expect(last.url).toBe(`https://proj.supabase.co/auth/v1/admin/users/${ID}`);
    expect(last.method).toBe('DELETE');
  });

  it('treats an already-deleted user as success (idempotent)', async () => {
    const { impl } = routed((h) => (h.url.includes('/auth/v1/admin/users') ? { status: 404 } : { status: 200, body: [] }));
    expect(await supabaseStore({ ...CFG, fetchImpl: impl }).deleteAccount!(ID)).toBe(true);
  });

  it('does not delete the auth user when the share purge fails', async () => {
    const { impl, hits } = routed((h) => (h.url.includes('/object/list/shares') ? { status: 500 } : { status: 200 }));
    await expect(supabaseStore({ ...CFG, fetchImpl: impl }).deleteAccount!(ID)).rejects.toThrow();
    expect(hits.some((h) => h.url.includes('/auth/v1/admin'))).toBe(false);
  });

  it('throws on an auth failure other than 404', async () => {
    const { impl } = routed((h) => (h.url.includes('/auth/v1/admin/users') ? { status: 500 } : { status: 200, body: [] }));
    await expect(supabaseStore({ ...CFG, fetchImpl: impl }).deleteAccount!(ID)).rejects.toThrow();
  });

  it('refuses a malformed id before any request', async () => {
    const { impl, hits } = routed(() => ({ status: 200 }));
    await expect(supabaseStore({ ...CFG, fetchImpl: impl }).deleteAccount!('../x')).rejects.toThrow();
    expect(hits).toEqual([]);
  });
});

describe('confirmedEmail', () => {
  // Network errors and timeouts count as transient too.
  it('marks a rejected fetch as transient', async () => {
    const store = supabaseStore({ url: 'https://p.supabase.co', serviceKey: 'k', fetchImpl: (async () => { throw new Error('timeout'); }) as typeof fetch });
    await expect(store.confirmedEmail!(ID)).rejects.toBeInstanceOf(TransientLookupError);
  });

  const ID = '11111111-2222-3333-4444-555555555555';
  const ask = (status: number, body: unknown) => supabaseStore({
    url: 'https://p.supabase.co', serviceKey: 'k',
    fetchImpl: (async () => new Response(JSON.stringify(body), { status })) as typeof fetch,
  }).confirmedEmail!(ID);

  it('returns the address only when auth.users says it is confirmed', async () => {
    expect(await ask(200, { id: ID, email: 'a@x', email_confirmed_at: '2026-01-01T00:00:00Z' })).toBe('a@x');
    expect(await ask(200, { id: ID, email: 'a@x', email_confirmed_at: null, user_metadata: { email_verified: true } })).toBeNull();
    expect(await ask(404, {})).toBeNull();
    expect(await ask(200, { id: ID, email: 'a@x', email_confirmed_at: '2026-01-01T00:00:00Z', banned_until: '2999-01-01T00:00:00Z' })).toBeNull();
  });

  it('throws when it could not ask, so the caller can tell that apart from a no', async () => {
    await expect(ask(503, {})).rejects.toBeInstanceOf(TransientLookupError);
    await expect(ask(401, {})).rejects.not.toBeInstanceOf(TransientLookupError);
    await expect(ask(403, {})).rejects.not.toBeInstanceOf(TransientLookupError);
    await expect(ask(200, { id: 'someone-else' })).rejects.toThrow();
  });
});
