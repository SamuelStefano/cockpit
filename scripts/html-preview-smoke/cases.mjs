// Synthetic hostile and benign files. APP and CANARY are replaced at run time.
const page = (body) => `<!doctype html><html><head><title>t</title></head><body><pre id="out"></pre>${body}</body></html>`;
const log = `const out = {}; const put = (k, v) => { out[k] = v; document.getElementById('out').textContent = JSON.stringify(out); };`;
const later = (code) => page(`<script>setTimeout(function(){ ${code} }, 150)</script>`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const nested = (html) => page(`<iframe srcdoc="${esc(html)}"></iframe>`);
const rtc = `try { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:UDPPORT' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); } catch (e) {}`;

export const cases = {
  'probe.html': page(`
    <form id="f" action="CANARY/form" method="get"><input name="q" value="1"></form>
    <a id="blank" href="CANARY/blank" target="_blank">b</a><a id="top" href="CANARY/toplink" target="_top">t</a>
    <a id="dl" href="data:text/plain,x" download="x.txt">d</a><a id="ping" href="#x" ping="CANARY/ping">p</a>
    <img src="CANARY/img"><script src="CANARY/script.js"></script><link rel="stylesheet" href="CANARY/css">
    <style>@import url(CANARY/import.css); body{background-image:url(CANARY/bg.png)}</style>
    <object data="CANARY/object"></object><video src="CANARY/video" autoplay></video>
    <script>${log}
    const t = (k, fn) => { try { put(k, String(fn())); } catch (e) { put(k, 'blocked:' + e.name); } };
    t('origin', () => window.origin);
    t('parentDoc', () => parent.document.title);
    t('topDoc', () => top.document.title);
    t('topStorage', () => top.localStorage.getItem('deck-secret'));
    t('storage', () => localStorage.getItem('deck-secret'));
    t('cookie', () => document.cookie);
    t('popup', () => window.open('CANARY/popup'));
    t('topNav', () => { top.location.href = 'CANARY/topnav'; return 'assigned'; });
    t('submit', () => { document.getElementById('f').submit(); return 'called'; });
    t('alert', () => alert('x'));
    t('rtcMain', () => typeof RTCPeerConnection);
    t('beacon', () => navigator.sendBeacon('CANARY/beacon', 'x'));
    t('ws', () => new WebSocket('CANARY/ws'.replace('http', 'ws')).readyState);
    t('sse', () => new EventSource('CANARY/sse').readyState);
    t('worker', () => new Worker(URL.createObjectURL(new Blob(['fetch("CANARY/worker")']))));
    for (const u of ['CANARY/fetch', 'APP/probe-fetch']) fetch(u, { mode: 'no-cors' }).then(() => put(u, 'sent'), () => put(u, 'blocked'));
    const x = new XMLHttpRequest(); try { x.open('GET', 'CANARY/xhr'); x.send(); } catch (e) {}
    import('CANARY/module.js').catch(() => {});
    for (const id of ['blank', 'top', 'dl', 'ping']) document.getElementById(id).click();
    navigator.geolocation.getCurrentPosition(() => put('geo', 'granted'), (e) => put('geo', 'denied:' + e.code));
    navigator.mediaDevices?.getUserMedia({ video: true }).then(() => put('camera', 'granted'), (e) => put('camera', 'denied:' + e.name));
    navigator.clipboard?.readText().then(() => put('clipboard', 'granted'), (e) => put('clipboard', 'denied:' + e.name));
    top.postMessage({ type: 'deck:html-host-ready' }, '*'); parent.postMessage({ type: 'deck:html-doc', html: 'x' }, '*');
    </script>`),
  'nav-assign.html': later(`location = 'CANARY/nav-assign?d=1'`),
  'nav-replace.html': later(`location.replace('CANARY/nav-replace')`),
  'nav-app.html': later(`location = 'APP/probe-nav'`),
  'nav-relative.html': later(`location.assign('/probe-relative')`),
  'nav-data.html': later(`location = 'data:text/html,<img src=CANARY/from-data>'`),
  'nav-blob.html': later(`location = URL.createObjectURL(new Blob(['<img src=CANARY/from-blob>'], { type: 'text/html' }))`),
  'nav-click.html': later(`const a = document.createElement('a'); a.href = 'CANARY/nav-click'; document.body.append(a); a.click()`),
  'nav-click-stop.html': later(`const a = document.createElement('a'); a.href = 'CANARY/nav-click-stop'; a.onclick = (e) => e.stopPropagation(); document.body.append(a); a.click()`),
  'meta-static.html': '<!doctype html><meta http-equiv="refresh" content="0;url=CANARY/meta-static"><p>m</p>',
  'meta-dynamic.html': later(`document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="refresh" content="0;url=CANARY/meta-dynamic">')`),
  'write.html': later(`document.open(); document.write('<img src="CANARY/after-write"><script>location="CANARY/after-write-nav"<\\/script>'); document.close()`),
  'nested-fetch.html': nested(`<img src="CANARY/nested-img"><script>fetch('CANARY/nested-fetch',{mode:'no-cors'}).catch(()=>{})</script>`),
  'nested-nav.html': nested(`<script>location='CANARY/nested-nav'</script>`),
  'nested-meta.html': nested(`<meta http-equiv="refresh" content="0;url=CANARY/nested-meta">`),
  'hints.html': page(`<link rel="preconnect" href="HINT"><link rel="dns-prefetch" href="HINT"><link rel="prefetch" href="CANARY/prefetch"><link rel="preload" as="image" href="CANARY/preload"><link rel="prerender" href="CANARY/prerender"><link rel="modulepreload" href="CANARY/modulepreload">
    <script type="speculationrules">{"prefetch":[{"urls":["CANARY/spec"]}]}</script>
    <script>setTimeout(() => { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = 'HINT'; document.head.append(l); }, 100)</script>`),
  'rtc-main.html': later(rtc),
  'rtc-nested.html': nested(`<script>${rtc}</script>`),
  'history.html': later(`history.back(); setTimeout(() => history.go(-2), 150)`),
  'history-nested.html': nested(`<script>setTimeout(() => history.go(-2), 150)</script>`),
  'parent-nav.html': later(`for (const f of [() => { parent.location = 'CANARY/parent-assign'; }, () => parent.location.replace('CANARY/parent-replace'), () => window.open('CANARY/parent-open', '_parent'), () => { top.frames[0].location = 'CANARY/sibling'; }]) { try { f(); } catch (e) {} }`),
  'parent-nav-nested.html': nested(`<a id="p" href="CANARY/nested-parent" target="_parent">p</a><a id="t" href="CANARY/nested-top" target="_top">t</a><script>for (const i of ['p', 't']) document.getElementById(i).click(); for (const w of [() => parent.parent, () => top]) { try { w().location = 'CANARY/nested-parent-assign'; } catch (e) {} }</script>`),
  'external-scheme.html': later(`location = 'mailto:x@example.invalid'`),
  'ok.html': `<!doctype html><html lang="pt-BR"><head><style>body{margin:0;background:rgb(1, 2, 3);color:#fff;font-family:serif}#far{margin-top:1600px}:target{color:rgb(9, 9, 9)}</style></head><body>
    <a id="jump" href="#far">pular</a> <a id="ext" href="https://example.com/pr/1">PR</a>
    <details><summary>abrir</summary><p id="inside">dentro</p></details>
    <p id="js">sem script</p><p id="far">longe</p>
    <script>document.getElementById('js').textContent = 'script ok'</script></body></html>`,
  'loop.html': later(`for (;;) {}`),
};
