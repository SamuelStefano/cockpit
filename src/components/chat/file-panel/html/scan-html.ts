export interface HtmlScan {
  // What the preview will not load or do, as UI labels.
  blocked: string[];
  externalLinks: boolean;
}

const inlineUrl = (v: string | null) => !v || /^\s*(data:|blob:|#|about:blank)/i.test(v);
const CSS_FETCH = /@import\b|url\(\s*["']?(?!\s*(?:data:|blob:|#))[^)"'\s]/i;
const NETWORK = /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+(?:WebSocket|EventSource|RTCPeerConnection)\b|\bimport\s*\(/;

// DOMParser builds an inert document: nothing in it runs or loads.
export function scanHtml(html: string): HtmlScan {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const all = (sel: string) => Array.from(doc.querySelectorAll(sel));
  const loads = (sel: string, attr: string) => all(sel).some((el) => !inlineUrl(el.getAttribute(attr)));
  const code = all('script').map((el) => el.textContent ?? '').join('\n');
  const css = [...all('style').map((el) => el.textContent ?? ''), ...all('[style]').map((el) => el.getAttribute('style') ?? '')].join('\n');
  const found: [string, boolean][] = [
    ['scripts externos', loads('script[src]', 'src')],
    ['estilos ou fontes externas', loads('link[rel~="stylesheet"][href]', 'href') || CSS_FETCH.test(css)],
    ['imagens ou mídia', loads('img[src], video[src], audio[src], source[src]', 'src') || loads('video[poster]', 'poster') || all('img[srcset], source[srcset]').length > 0],
    ['frames embutidos', all('iframe[src], frame[src], object, embed').length > 0],
    ['acesso à rede', NETWORK.test(code)],
    ['envio de formulário', all('form').length > 0],
  ];
  return {
    blocked: found.filter(([, hit]) => hit).map(([label]) => label),
    externalLinks: all('a[href], area[href]').some((el) => !/^\s*(#|javascript:)/i.test(el.getAttribute('href') ?? '')),
  };
}
