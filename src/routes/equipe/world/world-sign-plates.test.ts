import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plateText, platesVisible } from './world-sign-plates';
import { readSigns } from './world-signs';
import type { V2Map } from './world-v2-check';

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;

describe('sign plates', () => {
  it('turns directions into arrows and breaks crossings in two lines', () => {
    expect(plateText({ x: 0, y: 0, title: 'Rua A × Rua B', lines: ['Norte: Praça', 'Oeste: Banco'] }))
      .toEqual({ title: 'RUA A\n× RUA B', ways: ['↑ Praça', '← Banco'] });
  });

  it('keeps prose off the plate', () => {
    expect(plateText({ x: 0, y: 0, title: 'Banco', lines: ['Entrada pela Rua dos Projetos.'] }).ways).toEqual([]);
  });

  it('names every sign on the map', () => {
    expect(readSigns(map).map(plateText).filter((p) => !p.title)).toEqual([]);
  });

  it('hides the plates when zoomed far out', () => {
    expect(platesVisible(0.5)).toBe(false);
    expect(platesVisible(2)).toBe(true);
  });
});
