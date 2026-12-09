import { describe, expect, it } from 'vitest';
import { hitPlant, PLANT, plantLook } from './world-plant';

describe('power plant', () => {
  it('lights up only while the Deck is running there', () => {
    expect(plantLook('on')).toMatchObject({ lit: true, smoke: true });
    expect(plantLook('heavy-paused')).toMatchObject({ lit: true, smoke: false });
    expect(plantLook('off').lit).toBe(false);
    expect(plantLook('unknown').lit).toBe(false);
  });

  it('takes taps on the building only', () => {
    expect(hitPlant({ x: PLANT.x, y: PLANT.y - 30 })).toBe(true);
    expect(hitPlant({ x: PLANT.x + 60, y: PLANT.y - 30 })).toBe(false);
    expect(hitPlant({ x: PLANT.x, y: PLANT.y + 30 })).toBe(false);
  });
});

describe('plant footprint', () => {
  it('overlaps no house and blocks its own tiles', async () => {
    const { WORLD, isBlocked } = await import('./world-map');
    const { PLANT_TILES } = await import('./world-plant');
    for (const h of WORLD.houses) {
      const apart = h.x + h.w <= PLANT_TILES.x0 || h.x > PLANT_TILES.x1 || h.y + h.h <= PLANT_TILES.y0 || h.y > PLANT_TILES.y1;
      expect(apart, h.id).toBe(true);
    }
    expect(isBlocked(PLANT_TILES.x0, PLANT_TILES.y0)).toBe(true);
    expect(isBlocked(WORLD.avatarSpawn.x, WORLD.avatarSpawn.y)).toBe(false);
  });
});
