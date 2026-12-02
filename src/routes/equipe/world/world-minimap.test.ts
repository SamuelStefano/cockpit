import { describe, expect, it } from 'vitest';
import { clickToScroll, minimapSize, viewportRect, worldToMinimap } from './world-minimap';

describe('minimap helpers', () => {
  it('fits the world inside the box keeping aspect', () => {
    expect(minimapSize(2000, 1000, 200, 200)).toEqual({ scale: 0.1, w: 200, h: 100 });
    expect(minimapSize(0, 10, 100, 100)).toEqual({ scale: 0, w: 0, h: 0 });
  });
  it('maps world points and the viewport', () => {
    expect(worldToMinimap(500, 250, 0.1)).toEqual({ x: 50, y: 25 });
    expect(viewportRect({ x: 100, y: 200, w: 400, h: 300 }, 0.1)).toEqual({ x: 10, y: 20, w: 40, h: 30 });
  });
  it('centres the viewport on a click', () => {
    expect(clickToScroll(100, 50, 0.1, { w: 400, h: 200 }, 2000, 1000)).toEqual({ x: 800, y: 400 });
  });
  it('clamps to the world edges', () => {
    expect(clickToScroll(0, 0, 0.1, { w: 400, h: 200 }, 2000, 1000)).toEqual({ x: 0, y: 0 });
    expect(clickToScroll(200, 100, 0.1, { w: 400, h: 200 }, 2000, 1000)).toEqual({ x: 1600, y: 800 });
    expect(clickToScroll(5, 5, 0, { w: 400, h: 200 }, 2000, 1000)).toEqual({ x: 0, y: 0 });
  });
});
