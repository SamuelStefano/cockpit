import type { BoxPower, BoxPowerState } from '../../../components/power/box-power-view';
import type { Pt } from './world-v2-check';

export const PLANT: Pt = { x: 1776, y: 1022 };
const HALF_W = 34;
const HEIGHT = 76;

const T = 16;
export const PLANT_TILES = { x0: Math.floor((PLANT.x - HALF_W) / T), x1: Math.floor((PLANT.x + HALF_W) / T), y0: Math.floor((PLANT.y - HEIGHT) / T), y1: Math.floor((PLANT.y + 8) / T) };

export interface PlantBox {
  name: string;
  power: BoxPower;
  inFlight?: number;
  onPauseHeavy: (paused: boolean) => void;
  onDeckOff: (force: boolean) => void;
  onDismissInFlight?: () => void;
}

export interface PlantLook { lit: boolean; lamp: number; smoke: boolean }

const LOOKS: Record<BoxPowerState, PlantLook> = {
  on: { lit: true, lamp: 0x3fd17f, smoke: true },
  'heavy-paused': { lit: true, lamp: 0xf5a524, smoke: false },
  off: { lit: false, lamp: 0x4a4844, smoke: false },
  unknown: { lit: false, lamp: 0x8d8a85, smoke: false },
};

export const plantLook = (state: BoxPowerState): PlantLook => LOOKS[state];

export const hitPlant = (p: Pt): boolean => Math.abs(p.x - PLANT.x) <= HALF_W && p.y <= PLANT.y + 8 && p.y >= PLANT.y - HEIGHT;
