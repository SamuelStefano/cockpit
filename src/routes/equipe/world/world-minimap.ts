export interface MinimapSnapshot {
  worldW: number;
  worldH: number;
  houses: { x: number; y: number; w: number; h: number; color: string }[];
  bots: { x: number; y: number }[];
  view: { x: number; y: number; w: number; h: number };
}

export interface MinimapSize { scale: number; w: number; h: number }

export function minimapSize(worldW: number, worldH: number, maxW: number, maxH: number): MinimapSize {
  if (worldW <= 0 || worldH <= 0) return { scale: 0, w: 0, h: 0 };
  const scale = Math.min(maxW / worldW, maxH / worldH);
  return { scale, w: Math.round(worldW * scale), h: Math.round(worldH * scale) };
}

export const worldToMinimap = (x: number, y: number, scale: number): { x: number; y: number } => ({ x: x * scale, y: y * scale });

export function viewportRect(view: MinimapSnapshot['view'], scale: number): { x: number; y: number; w: number; h: number } {
  return { x: view.x * scale, y: view.y * scale, w: view.w * scale, h: view.h * scale };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// Minimap point (px) to the camera scroll that centres the viewport there, kept inside the world.
export function clickToScroll(mx: number, my: number, scale: number, view: { w: number; h: number }, worldW: number, worldH: number): { x: number; y: number } {
  if (scale <= 0) return { x: 0, y: 0 };
  const x = mx / scale - view.w / 2;
  const y = my / scale - view.h / 2;
  return { x: clamp(x, 0, Math.max(0, worldW - view.w)), y: clamp(y, 0, Math.max(0, worldH - view.h)) };
}
