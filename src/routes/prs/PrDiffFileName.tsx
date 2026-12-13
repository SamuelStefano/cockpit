import { useLayoutEffect, useRef, useState } from 'react';
import { fileNameLines } from './file-name-lines';

const PROBE = '0'.repeat(20);

export function PrDiffFileName({ name, className }: { name: string; className: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [max, setMax] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const char = (probe.current?.getBoundingClientRect().width ?? 0) / PROBE.length;
      if (char && box.current?.clientWidth) setMax(Math.floor(box.current.clientWidth / char));
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    observer.observe(probe.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={box} className={`relative min-w-0 flex-1 overflow-hidden ${className}`}>
      <span ref={probe} aria-hidden className="invisible absolute whitespace-nowrap">{PROBE}</span>
      {fileNameLines(name, max).map((line, i) => <span key={i} data-name-line className="block whitespace-nowrap">{line}</span>)}
    </span>
  );
}
