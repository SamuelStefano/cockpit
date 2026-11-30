import { toolPath, type PathRef } from './looks-like-path';

const LINE = /(?::|#L)(\d+)(?:[:-]L?\d+)?$/;
const HTML_EXT = /\.html?$/i;

export const isHtmlPath = (path: string): boolean => HTML_EXT.test(path);

// A markdown link whose target is a local HTML file. As an <a> it would resolve
// against the Deck's own URL and just load the app again.
export function htmlLinkRef(url: string): PathRef | null {
  let s = url.trim().replace(/^<(.*)>$/, '$1');
  const m = LINE.exec(s);
  const line = m ? Number(m[1]) : undefined;
  if (m) s = s.slice(0, m.index);
  s = s.split(/[?#]/)[0];
  try { s = decodeURIComponent(s); } catch { /* a literal % in the name */ }
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[\\/]{2}/.test(s) || !HTML_EXT.test(s)) return null;
  const path = toolPath(s.replace(/^(\.\/)+/, ''));
  return path ? { path, ...(line ? { line } : {}) } : null;
}
