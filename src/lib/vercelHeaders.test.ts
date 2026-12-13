import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import config from '../../vercel.json';

type Rule = { source: string; headers: { key: string; value: string }[] };
const rules = config.headers as Rule[];
const value = (r: Rule, key: string) => r.headers.find((h) => h.key === key)?.value ?? '';

describe('vercel.json headers', () => {
  const app = rules.find((r) => r.source === '/((?!sandbox/).*)')!;
  const sandboxIdx = rules.findIndex((r) => r.source === '/sandbox/(.*)');

  it('keeps the strict CSP on the app', () => {
    const csp = value(app, 'Content-Security-Policy');
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).toMatch(/frame-src 'self'/);
  });

  it('overrides the CSP for /sandbox/* and comes after the catch-all', () => {
    expect(sandboxIdx).toBeGreaterThan(rules.indexOf(app));
    const csp = value(rules[sandboxIdx], 'Content-Security-Policy');
    expect(csp).toContain("'unsafe-inline'");
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(value(rules[sandboxIdx], 'X-Frame-Options')).toBe('SAMEORIGIN');
  });
});

describe('vercel.json static pages', () => {
  const rewrites = config.rewrites as { source: string; destination: string }[];
  const catchAll = rewrites.findIndex((r) => r.source === '/(.*)');

  it('serves the store pages before the SPA catch-all', () => {
    const page = rewrites.findIndex((r) => r.destination === '/$1/index.html');
    expect(page).toBeGreaterThanOrEqual(0);
    expect(page).toBeLessThan(catchAll);
    for (const slug of ['privacy', 'support', 'terms']) {
      expect(new RegExp(`^${rewrites[page].source}$`).test(`/${slug}`)).toBe(true);
    }
  });

  it('ships the pages as real HTML with no script (the CSP forbids inline script)', () => {
    for (const slug of ['privacy', 'support', 'terms']) {
      const html = readFileSync(resolve(__dirname, `../../public/${slug}/index.html`), 'utf8');
      expect(html).toMatch(/<h1>/);
      expect(html).toContain('tainan@devfellowship.com');
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/\son[a-z]+=/i);
    }
  });
});

describe('app CSP hosts (vercel.json and deploy/web/nginx.conf)', () => {
  const vercelCsp = value(rules.find((r) => r.source === '/((?!sandbox/).*)')!, 'Content-Security-Policy');
  const nginxCsp = /set \$csp "([^"]+)"/.exec(readFileSync(resolve(__dirname, '../../deploy/web/nginx.conf'), 'utf8'))![1];
  const directive = (csp: string, name: string) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '').split(/\s+/).slice(1);

  it.each([['vercel', vercelCsp], ['nginx', nginxCsp]])('%s: connect-src lists every WebSocket host, no bare wss:', (_, csp) => {
    const connect = directive(csp, 'connect-src');
    expect(connect).not.toContain('wss:');
    expect(connect).not.toContain('https:');
    for (const host of ['wss://deck-relay.devfellowship.com', 'https://deck-relay.devfellowship.com', 'wss://deck-relay.163-176-220-63.sslip.io', 'wss://api.elevenlabs.io', 'wss://ikxtdssxmcgipyfpwmar.supabase.co']) {
      expect(connect).toContain(host);
    }
  });

  it.each([['vercel', vercelCsp], ['nginx', nginxCsp]])('%s: images only from the app, data: and blob:', (_, csp) => {
    expect(directive(csp, 'img-src')).toEqual(["'self'", 'data:', 'blob:']);
  });

  it.each([['vercel', vercelCsp], ['nginx', nginxCsp]])('%s: frames keep https: for sandbox previews but drop data:', (_, csp) => {
    expect(directive(csp, 'frame-src')).toEqual(["'self'", 'blob:', 'https:']);
  });

  it('the hosts the client dials are in the CSP', async () => {
    const { DEFAULT_RELAY_WS } = await import('../cockpit/session');
    const scribe = readFileSync(resolve(__dirname, '../components/chat/call/scribe-capture.ts'), 'utf8');
    const scribeOrigin = new URL(/SCRIBE_URL = '([^']+)'/.exec(scribe)![1]).origin;
    for (const csp of [vercelCsp, nginxCsp]) {
      expect(directive(csp, 'connect-src')).toContain(new URL(DEFAULT_RELAY_WS).origin);
      expect(directive(csp, 'connect-src')).toContain(scribeOrigin);
    }
  });
});

describe('nginx compression', () => {
  it('gzips the bundle, which nginx leaves raw by default', () => {
    const conf = readFileSync(resolve(__dirname, '../../deploy/web/nginx.conf'), 'utf8');
    expect(conf).toMatch(/^\s*gzip on;/m);
    expect(/gzip_types ([^;]+);/.exec(conf)?.[1].split(' ')).toEqual(expect.arrayContaining(['application/javascript', 'text/css']));
  });
});
