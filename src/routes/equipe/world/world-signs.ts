import { objects, propsOf, type Pt, type V2Map } from './world-v2-check';

export interface ReadSign { x: number; y: number; title: string; lines: string[] }

export const SIGN_REACH = 44;

export function readSigns(m: V2Map): ReadSign[] {
  return objects(m).flatMap((o) => {
    const p = propsOf(o);
    if (p.kind !== 'read-sign' || typeof p.title !== 'string') return [];
    return [{ x: o.x, y: o.y, title: p.title, lines: String(p.text ?? '').split('\n').filter(Boolean) }];
  });
}

export function nearestSign(from: Pt, signs: readonly ReadSign[], reach = SIGN_REACH): ReadSign | null {
  let best: ReadSign | null = null;
  let bestD = reach;
  for (const s of signs) {
    const d = Math.hypot(s.x - from.x, s.y - from.y);
    if (d <= bestD) { best = s; bestD = d; }
  }
  return best;
}

export const onSign = (p: Pt, s: ReadSign): boolean => Math.abs(p.x - s.x) <= 18 && p.y >= s.y - 46 && p.y <= s.y + 16;
