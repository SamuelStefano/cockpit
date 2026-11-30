import { useMemo, useState } from 'react';
import { scanHtml } from './scan-html';

export type HtmlView = 'preview' | 'code';

export function useHtmlFileView(text: string, line: number | undefined) {
  const [view, setView] = useState<HtmlView>(line ? 'code' : 'preview');
  // The exact text the person asked to run: a newer copy of the file, a reopen or
  // a reload all need a new click, so a script that froze the tab cannot trap.
  const [ran, setRan] = useState<string | null>(null);
  const scan = useMemo(() => scanHtml(text), [text]);
  return {
    view,
    scan,
    running: view === 'preview' && ran === text,
    run: () => setRan(text),
    stop: () => setRan(null),
    show: (next: HtmlView) => { setView(next); setRan(null); },
  };
}
