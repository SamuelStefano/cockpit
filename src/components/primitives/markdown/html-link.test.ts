import { describe, it, expect } from 'vitest';
import { htmlLinkRef, isHtmlPath } from './html-link';

describe('htmlLinkRef', () => {
  it.each([
    ['report-call-0000/status.html', 'report-call-0000/status.html'],
    ['status.htm', 'status.htm'],
    ['./out/index.HTML', 'out/index.HTML'],
    ['/home/u/out/a.html', '/home/u/out/a.html'],
    ['~/out/a.html', '~/out/a.html'],
    ['<my file.html>', 'my file.html'],
    ['my%20file.html', 'my file.html'],
    ['100%.html', '100%.html'],
    ['a.html#section', 'a.html'],
    ['a.html?x=1', 'a.html'],
  ])('opens %s as a file', (url, path) => {
    expect(htmlLinkRef(url)).toEqual({ path });
  });

  it('keeps the line the reference names', () => {
    expect(htmlLinkRef('a.html:12')).toEqual({ path: 'a.html', line: 12 });
    expect(htmlLinkRef('d/a.html#L3-L9')).toEqual({ path: 'd/a.html', line: 3 });
  });

  it.each([
    'https://example.com/a.html', 'http://localhost/a.html', '//example.com/a.html', '\\\\host\\a.html',
    'javascript:alert(1)//.html', 'data:text/html,x.html', 'file:///etc/a.html', 'mailto:a@b.html',
    '../a.html', '%2e%2e/a.html', 'a.md', '#a.html', 'page', 'a%0A.html',
  ])('leaves %s alone', (url) => {
    expect(htmlLinkRef(url)).toBeNull();
  });

  it('knows html files by extension', () => {
    expect(isHtmlPath('x/y.HTM')).toBe(true);
    expect(isHtmlPath('x.html.md')).toBe(false);
  });
});
