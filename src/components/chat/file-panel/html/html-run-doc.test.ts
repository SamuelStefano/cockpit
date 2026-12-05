// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HTML_RUN_ALLOW, HTML_RUN_CSP, HTML_RUN_SANDBOX, HTML_RUN_SRC, htmlRunDoc } from './html-run-doc';

const host = readFileSync(resolve(process.cwd(), `public${HTML_RUN_SRC}`), 'utf8');
const META = `<meta http-equiv="Content-Security-Policy" content="${HTML_RUN_CSP}">`;

describe('html preview isolation', () => {
  it('only allows scripts in the sandbox, in the app frame and in the host child', () => {
    expect(HTML_RUN_SANDBOX).toBe('allow-scripts');
    expect(host).toContain("setAttribute('sandbox', 'allow-scripts')");
    expect(host).not.toMatch(/allow-(same-origin|top-navigation|popups|forms|modals|downloads)/);
  });

  it('denies every network and navigation source', () => {
    for (const d of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "base-uri 'none'", "worker-src 'none'", "object-src 'none'"]) {
      expect(HTML_RUN_CSP).toContain(d);
    }
    expect(HTML_RUN_CSP).not.toMatch(/https?:|\*|'self'|unsafe-eval/);
  });

  it('ships the host page with the very same policy, before its script', () => {
    expect(host).toContain(META);
    expect(host.indexOf(META)).toBeLessThan(host.indexOf('<script>'));
  });

  it('refuses to work unframed or on a real origin, and listens to its parent only', () => {
    expect(host).toContain("window.origin !== 'null' || window.parent === window");
    expect(host).toContain('e.source !== window.parent');
  });

  it('denies device and clipboard permissions', () => {
    for (const f of ['camera', 'microphone', 'geolocation', 'clipboard-read', 'clipboard-write']) {
      expect(HTML_RUN_ALLOW).toContain(`${f} 'none'`);
    }
  });

  it.each([
    '<script>fetch("/x")</script><head></head>',
    '<!-- <head> --><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head>',
    '<header></header><base href="https://evil.example/">',
    '﻿<!DOCTYPE html><html></html>',
  ])('puts the policy ahead of any file content: %s', (file) => {
    const doc = htmlRunDoc(file);
    const body = file.replace(/^﻿/, '');
    expect(doc.endsWith(body)).toBe(true);
    expect(doc.indexOf(META)).toBeLessThan(doc.length - body.length);
    const parsed = new DOMParser().parseFromString(doc, 'text/html');
    expect(parsed.head.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toBe(HTML_RUN_CSP);
  });

  it('keeps the file rendering mode', () => {
    expect(htmlRunDoc('<!-- a --><!DOCTYPE html><p>x').startsWith('<!DOCTYPE html><meta')).toBe(true);
    expect(htmlRunDoc('<p>quirks').startsWith('<meta')).toBe(true);
  });

  it('runs the history and link guard before the file', () => {
    const doc = htmlRunDoc('<script>history.back()</script>');
    expect(doc.indexOf('History.prototype')).toBeGreaterThan(0);
    expect(doc.indexOf('History.prototype')).toBeLessThan(doc.indexOf('<script>history.back()'));
  });

  it('adds no styling of its own', () => {
    expect(htmlRunDoc('<p>x')).not.toMatch(/<style|tailwind|padding|background/i);
  });
});
