import { useEffect, useRef } from 'react';
import type { WorldHandle } from './world/world-scene';
import { clickToScroll, minimapSize, viewportRect, type MinimapSnapshot } from './world/world-minimap';

const MAX_W = 176;
const MAX_H = 120;

export function WorldMinimap({ world }: { world: { current: WorldHandle | null } }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const snap = useRef<MinimapSnapshot | null>(null);

  useEffect(() => {
    const draw = () => {
      const el = canvas.current;
      const s = world.current?.minimap?.();
      if (!(window as any).__mmlog) { (window as any).__mmlog = 1; console.log('MM', !!world.current, typeof world.current?.minimap, !!s, !!el); }
      if (!el || !s) return;
      snap.current = s;
      const { scale, w, h } = minimapSize(s.worldW, s.worldH, MAX_W, MAX_H);
      if (el.width !== w) el.width = w;
      if (el.height !== h) el.height = h;
      const g = el.getContext('2d');
      if (!g) return;
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#14110f';
      g.fillRect(0, 0, w, h);
      for (const b of s.houses) { g.fillStyle = b.color; g.globalAlpha = 0.55; g.fillRect(b.x * scale, b.y * scale, Math.max(2, b.w * scale), Math.max(2, b.h * scale)); }
      g.globalAlpha = 1;
      g.fillStyle = '#3fd17f';
      for (const b of s.bots) g.fillRect(Math.round(b.x * scale) - 1, Math.round(b.y * scale) - 1, 3, 3);
      const v = viewportRect(s.view, scale);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      g.strokeRect(Math.round(v.x) + 0.5, Math.round(v.y) + 0.5, Math.max(2, Math.round(v.w)), Math.max(2, Math.round(v.h)));
    };
    draw();
    const id = setInterval(draw, 120);
    return () => clearInterval(id);
  }, [world]);

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = snap.current;
    const el = canvas.current;
    if (!s || !el) return;
    const r = el.getBoundingClientRect();
    const { scale } = minimapSize(s.worldW, s.worldH, MAX_W, MAX_H);
    const p = clickToScroll(e.clientX - r.left, e.clientY - r.top, scale, s.view, s.worldW, s.worldH);
    world.current?.scrollTo?.(p.x, p.y);
  };

  return (
    <canvas
      ref={canvas} role="img" aria-label="Minimapa da vila" data-world-minimap
      className="block cursor-pointer touch-none rounded border border-white/15"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (e.buttons) move(e); }}
    />
  );
}
