// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { scanHtml } from './scan-html';

describe('scanHtml', () => {
  it('is quiet for a self-contained page', () => {
    const page = '<style>a{background:url(data:image/png;base64,AA)}</style><a href="#x">x</a><details><summary>s</summary></details><img src="data:image/png;base64,AA"><script>document.title="a"</script>';
    expect(scanHtml(page)).toEqual({ blocked: [], externalLinks: false });
  });

  it('names what the preview will block', () => {
    const page = '<script src="app.js"></script><link rel="stylesheet" href="https://x.example/a.css"><img src="logo.png"><iframe src="/a"></iframe><form></form><script>fetch("/api")</script>';
    expect(scanHtml(page).blocked).toEqual(['scripts externos', 'estilos ou fontes externas', 'imagens ou mídia', 'frames embutidos', 'acesso à rede', 'envio de formulário']);
  });

  it('flags links that leave the file', () => {
    expect(scanHtml('<a href="https://github.com/o/r/pull/1">PR</a>').externalLinks).toBe(true);
    expect(scanHtml('<a href="other.html">o</a>').externalLinks).toBe(true);
  });
});
