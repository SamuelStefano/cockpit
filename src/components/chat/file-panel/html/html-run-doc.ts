export const HTML_RUN_SRC = '/sandbox/html-run.html';
export const HTML_RUN_SANDBOX = 'allow-scripts';

export const HTML_RUN_ALLOW = [
  'camera', 'microphone', 'geolocation', 'clipboard-read', 'clipboard-write', 'display-capture',
  'payment', 'usb', 'serial', 'bluetooth', 'hid', 'midi', 'fullscreen', 'autoplay',
  'publickey-credentials-get', 'screen-wake-lock', 'web-share', 'xr-spatial-tracking',
].map((f) => `${f} 'none'`).join('; ');

export const HTML_RUN_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "manifest-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "webrtc 'block'",
].join('; ');

// Runs before the file. Two jobs: keep `#anchor` links working (in a srcdoc they
// resolve against the host's URL and would navigate) and swallow other links,
// which could only end in a blocked page. Removing WebRTC and history traversal is
// defence in depth, NOT a boundary: a nested frame gets a fresh realm.
const PRELUDE = `(function () {
  var me = document.currentScript;
  if (me) me.remove();
  ['RTCPeerConnection', 'webkitRTCPeerConnection'].forEach(function (k) {
    try { Object.defineProperty(window, k, { value: undefined, writable: false, configurable: false }); } catch (e) {}
  });
  // WebKit lets a frame walk the tab history, which would take the Deck with it.
  ['back', 'forward', 'go'].forEach(function (k) {
    try { Object.defineProperty(History.prototype, k, { value: function () {}, writable: false, configurable: false }); } catch (e) {}
  });
  window.addEventListener('click', function (e) {
    if (e.defaultPrevented) return;
    var path = e.composedPath();
    for (var i = 0; i < path.length; i++) {
      var tag = String(path[i].localName || '');
      if ((tag !== 'a' && tag !== 'area') || !path[i].hasAttribute('href')) continue;
      var href = path[i].getAttribute('href').trim();
      if (/^javascript:/i.test(href)) return;
      e.preventDefault();
      if (href.charAt(0) === '#') location.replace('about:srcdoc' + href);
      return;
    }
  });
})();`;

const DOCTYPE = /^(?:\s|<!--[\s\S]*?-->)*(<!doctype[^>]*>)/i;

// The policy is the first thing the parser sees, so nothing in the file can run
// or load before it, and a later <meta> can only tighten it. The file's own
// doctype is repeated in front to keep its rendering mode.
export function htmlRunDoc(html: string): string {
  const source = html.replace(/^﻿/, '');
  const doctype = DOCTYPE.exec(source)?.[1] ?? '';
  return `${doctype}<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_RUN_CSP}">`
    + `<meta http-equiv="x-dns-prefetch-control" content="off"><script>${PRELUDE}</script>${source}`;
}
