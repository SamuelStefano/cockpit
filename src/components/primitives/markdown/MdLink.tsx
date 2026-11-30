import { useContext } from 'react';
import { safeHref } from '../../../lib/safe-href';
import { FilePathContext } from './file-path-context';
import { htmlLinkRef } from './html-link';
import { tokens } from '../tokens';

const link = '[overflow-wrap:anywhere] text-orange-400 underline decoration-orange-400/40 underline-offset-2 transition hover:decoration-orange-400';

export function MdLink({ label, url }: { label: string; url: string }) {
  const files = useContext(FilePathContext);
  const file = files ? htmlLinkRef(url) : null;
  if (files && file) {
    return (
      <button type="button" title="Abrir arquivo" onClick={() => files.open(file.path, file.line)}
        className={`cursor-pointer rounded-sm text-left [font:inherit] ${link} ${tokens.focusRing}`}>
        {label}
      </button>
    );
  }
  const href = safeHref(url);
  if (href === undefined) return <span>{label}</span>;
  return <a href={href} target="_blank" rel="noreferrer" className={link}>{label}</a>;
}
