import { useEffect, useRef, useState, type ReactNode } from 'react';

interface EdgeScrollProps { className?: string; fadeFrom: string; children: ReactNode }

export function EdgeScroll({ className = '', fadeFrom, children }: EdgeScrollProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => { el.removeEventListener('scroll', measure); ro?.disconnect(); };
  }, []);
  return (
    <div className="relative min-w-0">
      <div ref={ref} className={className}>{children}</div>
      {more && <span aria-hidden data-edge-fade className={`pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l to-transparent ${fadeFrom}`} />}
    </div>
  );
}
