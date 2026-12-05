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
