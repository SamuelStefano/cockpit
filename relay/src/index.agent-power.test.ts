import { describe, it, expect, afterEach } from 'vitest';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { generateKeyPairSync, sign as edSign } from 'node:crypto';
import { createRelay, type RelayStore } from './index';

let server: Server | null = null;
const open: WebSocket[] = [];
afterEach(() => { for (const w of open.splice(0)) { try { w.terminate(); } catch { /* gone */ } } server?.close(); server = null; });

const BOX = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ON = 'wsl -- bash "/r/scripts/deck-power.sh" on';

async function relayFor(role: 'root' | 'fellow') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const store: RelayStore = {
    async agentById(id) { return id === BOX ? { accountId: 'acc', publicKey: pub } : null; },
    async isAdmin() { return false; }, async listAccounts() { return []; }, async setAdmin() { return true; },
    async markAgentSeen() {}, async createPairingCode() { return { code: 'x', expiresAt: '' }; },
    async consumePairingCode() { return null; }, async createAgent() { return null; },
    async listBoxes() { return [{ id: BOX, label: 'pc', lastSeen: null }, { id: OTHER, label: 'vps', lastSeen: null }]; },
    async renameBox() { return false; }, async revokeBox() { return false; },
  };
  const relay = createRelay({ iss: 't', jwksUrl: 'http://x', rootEmails: '', store, resolveIdentity: async (tok) => (tok === 'me' ? { accountId: 'acc', email: 'a@x', role, expMs: Date.now() + 3600_000 } : null) });
  server = relay.server;
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const base = `ws://127.0.0.1:${(server!.address() as AddressInfo).port}`;

  const agent = async () => {
    const ws = new WebSocket(`${base}/agent`);
    open.push(ws);
    await new Promise<void>((resolve) => {
      ws.on('open', () => ws.send(JSON.stringify({ t: 'agent-hello', agentId: BOX })));
      ws.on('message', (raw) => {
        const m = JSON.parse(raw.toString());
        if (m.t === 'challenge') ws.send(JSON.stringify({ t: 'agent-auth', sig: edSign(null, Buffer.from(`${m.nonce}.${BOX}`), privateKey).toString('base64') }));
        if (m.t === 'agent-ready') resolve();
      });
    });
    return ws;
  };
  const browser = async () => {
    const ws = new WebSocket(`${base}/ws?token=me&box=${BOX}`);
    open.push(ws);
    const frames: Array<Record<string, unknown>> = [];
    ws.on('message', (raw) => frames.push(JSON.parse(raw.toString())));
    await new Promise<void>((r) => ws.on('open', () => r()));
    return { ws, frames };
  };
  return { agent, browser };
}

const settle = () => new Promise((r) => setTimeout(r, 80));
const lastPower = (frames: Array<Record<string, unknown>>, id = BOX) => {
  const f = frames.filter((m) => m.t === 'boxes').at(-1) as { boxes: Array<{ id: string; power: unknown }> } | undefined;
  return f?.boxes.find((b) => b.id === id)?.power;
};
const report = (over: Record<string, unknown> = {}) => JSON.stringify({ t: 'agent-power', state: 'heavy-paused', canPowerOff: true, canPauseHeavy: true, onCommand: ON, ...over });

describe('agent-power report', () => {
  it('shows an online box without a report as on with no controls', async () => {
    const r = await relayFor('root');
    const b = await r.browser();
    await r.agent();
    await settle();
    expect(lastPower(b.frames)).toEqual({ state: 'on', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null });
    expect(lastPower(b.frames, OTHER)).toEqual({ state: 'unknown', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null });
  });

  it('binds the report to the authenticated box, never to a field of the frame, and never forwards it', async () => {
    const r = await relayFor('root');
    const b = await r.browser();
    const a = await r.agent();
    a.send(report({ agentId: OTHER, box: OTHER }));
    await settle();
    expect(lastPower(b.frames)).toMatchObject({ state: 'heavy-paused', canPowerOff: true, canPauseHeavy: true, onCommand: ON });
    expect(typeof (lastPower(b.frames) as { at: unknown }).at).toBe('number');
    expect(lastPower(b.frames, OTHER)).toMatchObject({ state: 'unknown' });
    expect(b.frames.some((m) => m.t === 'agent-power')).toBe(false);
  });

  it('drops invalid reports', async () => {
    const r = await relayFor('root');
    const b = await r.browser();
    const a = await r.agent();
    a.send(report({ state: 'on' }));
    await settle();
    a.send(report({ state: 'unknown' }));
    a.send(report({ canPowerOff: 'yes' }));
    a.send(report({ onCommand: 'evil\u001b]52;c;x\u0007' }));
    a.send(report({ onCommand: 'x'.repeat(600) }));
    await settle();
    expect(lastPower(b.frames)).toMatchObject({ state: 'on', canPowerOff: true, onCommand: ON });
  });

  it('keeps an announced off after the box goes, and forgets it when it comes back', async () => {
    const r = await relayFor('root');
    const b = await r.browser();
    const a = await r.agent();
    a.send(report({ state: 'off' }));
    await settle();
    a.close();
    await settle();
    expect(lastPower(b.frames)).toMatchObject({ state: 'off', canPowerOff: false, canPauseHeavy: false, onCommand: ON });
    await r.agent();
    await settle();
    expect(lastPower(b.frames)).toMatchObject({ state: 'on', canPowerOff: false, onCommand: null, at: null });
  });

  it('shows a box that dropped without announcing off as unknown', async () => {
    const r = await relayFor('root');
    const b = await r.browser();
    const a = await r.agent();
    a.send(report({ state: 'on' }));
    await settle();
    a.close();
    await settle();
    expect(lastPower(b.frames)).toEqual({ state: 'unknown', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null });
  });

  it('gives a non-root account no controls and no command, and refuses its box-power-set', async () => {
    const r = await relayFor('fellow');
    const b = await r.browser();
    const a = await r.agent();
    const toAgent: string[] = [];
    a.on('message', (raw) => toAgent.push(raw.toString()));
    a.send(report());
    await settle();
    expect(lastPower(b.frames)).toMatchObject({ state: 'heavy-paused', canPowerOff: false, canPauseHeavy: false, onCommand: null });
    b.ws.send(JSON.stringify({ t: 'box-power-set', action: 'off', confirm: true }));
    await settle();
    expect(b.frames.some((m) => m.t === 'error' && m.denied === 'box-power-set')).toBe(true);
    expect(toAgent.some((s) => s.includes('box-power-set'))).toBe(false);
  });
});
