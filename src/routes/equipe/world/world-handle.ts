import type { PanelModel } from './world-panel';
import type { HouseOf } from './house-health';
import type { RondaItem } from '../../../../shared/ronda';
import type { BoxPowerState } from '../../../components/power/box-power-view';
import type { DepartmentId } from '../../../../shared/departments';
import type { TeamWallItem } from '../../../../shared/team-wall';
import type { MinimapSnapshot } from './world-minimap';
import type { CameraMode } from './camera-mode';
import type { WorldView } from './world-state';

export interface WorldOptions {
  parent: HTMLElement;
  mode: CameraMode;
  coarse: boolean;
  onOpenBot: (id: string) => void;
  onToggleBot: (id: string) => void;
  onOpenHouse?: (department: DepartmentId) => void;
  onOpenHouseRonda?: (house: string) => void;
  onUsePc?: () => void;
  onReady?: () => void;
  onSpeedChange?: (speed: number) => void;
  onWallVisible?: (visible: boolean) => void;
  onOpenCarrier?: () => void;
  walkKeys?: () => boolean;
  onOpenPlant?: () => void;
  passeio?: boolean;
}

export interface WorldHandle {
  update: (view: WorldView) => void;
  setMode: (mode: CameraMode) => void;
  setRecording: (recording: boolean) => void;
  setSpeed?: (speed: number) => void;
  getSpeed?: () => number;
  setSelection: (selecting: boolean, ids: string[]) => void;
  follow: (id: string | null) => void;
  screenPos: (id: string) => { x: number; y: number; w: number; h: number } | null;
  celebrate: (id: string) => void;
  // Virtual stick, each axis in -1..1; (0, 0) releases it.
  setStick: (x: number, y: number) => void;
  callCar?: () => void;
  flyTo?: (id: string) => void;
  scrollTo?: (x: number, y: number) => void;
  minimap?: () => MinimapSnapshot;
  setWall?: (items: readonly TeamWallItem[]) => void;
  setPanel?: (model: PanelModel) => void;
  setRonda?: (items: readonly RondaItem[] | null, offline?: ReadonlySet<string>) => void;
  houseOf?: () => HouseOf;
  setPlant?: (state: BoxPowerState | null) => void;
  refresh: () => void;
  destroy: () => void;
}
