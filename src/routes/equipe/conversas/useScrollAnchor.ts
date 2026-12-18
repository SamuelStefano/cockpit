import { useCallback, useLayoutEffect, useRef } from 'react';

interface Anchor { key: string; offset: number }

export function useScrollAnchor<T extends HTMLElement>(deps: unknown) {
  const ref = useRef<T>(null);
  const anchor = useRef<Anchor | null>(null);
  const capture = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollTop <= 8) { anchor.current = null; return; }
    const top = el.getBoundingClientRect().top;
    for (const node of el.querySelectorAll<HTMLElement>('[data-thread]')) {
      const r = node.getBoundingClientRect();
      if (r.bottom > top) { anchor.current = { key: node.dataset.thread!, offset: r.top - top }; return; }
    }
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    const a = anchor.current;
    if (!el || !a) return;
    const node = [...el.querySelectorAll<HTMLElement>('[data-thread]')].find((n) => n.dataset.thread === a.key);
    if (!node) return;
    const diff = node.getBoundingClientRect().top - el.getBoundingClientRect().top - a.offset;
    if (diff) el.scrollTop += diff;
  }, [deps]);
  return { ref, onScroll: capture };
}
