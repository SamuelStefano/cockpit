import type Phaser from 'phaser';
import { footBlocked, type Box, type Solids } from './world-collision';
import { NO_ROOM_MS, addSolid, carPrompt, exitSpot, nearestBox, removeSolid } from './world-car-door';
import { footArea, reclaimCar } from './world-car-return';
import { avoidCars, stepCar, type CarState, type DriveInput } from './world-drive';
import { boxOnRoad, roadTiles } from './world-road-mask';
import { footBox, spriteBase } from './world-vehicle-size';
import { VEHICLE_MODELS, type VehicleModel } from './world-traffic';
import { objects, propsOf, type Pt, type V2Map } from './world-v2-check';
import { charDepth, tileAt, type V2Depths } from './world-v2-layout';

const HOLD_MS = 180;
const TAP_MS = 350;
const HOLD_DEADZONE = 24;
const WHEEL_PX = 7;

export interface Prompt {
  c: Phaser.GameObjects.Container;
  w: number;
  h: number;
  say: (text: string) => void;
}

export interface PlayerCarsHost {
  scene: Phaser.Scene;
  map: V2Map;
  solids: Solids;
  reach: Set<number>;
  depths: V2Depths;
  avatar: Phaser.GameObjects.Sprite;
  avatarLabel: Phaser.GameObjects.Container;
  prompt: Prompt;
  texture: string;
  rows: Record<string, Record<string, number>>;
}

interface Car {
  model: VehicleModel;
  state: CarState;
  box: Box;
  sprite: Phaser.GameObjects.Sprite;
  odo: number;
  home: CarState;
  blockedMs: number;
}

export class PlayerCars {
  private readonly cars: Car[];
  private readonly road: Set<number>;
  private current: Car | null = null;
  private noRoomUntil = 0;

  constructor(private readonly host: PlayerCarsHost) {
    const { map } = host;
    this.road = roadTiles(map);
    this.cars = objects(map).filter((o) => propsOf(o).kind === 'parked-car').map((o) => {
      const p = propsOf(o);
      const model = VEHICLE_MODELS.find((m) => m === p.model) ?? 'hatch';
      const state: CarState = { x: o.x, y: o.y, face: p.face === 'down' ? 'down' : 'up', speed: 0 };
      const car: Car = { model, state, box: footBox(model, state.face, state), sprite: host.scene.add.sprite(0, 0, host.texture, 0).setOrigin(0.5, 1), odo: 0, home: state, blockedMs: 0 };
      addSolid(map, host.solids, car.box);
      this.draw(car);
      return car;
    });
  }

  get driving(): boolean {
    return this.current !== null;
  }

  engineSource(): { x: number; y: number; moving: boolean } | null {
    const s = this.current?.state;
    return s ? { x: s.x, y: s.y, moving: s.speed > 0 } : null;
  }

  footprints(): Box[] {
    return this.cars.map((c) => c.box);
  }

  private near(): Car | null {
    return this.cars[nearestBox(this.host.avatar, this.cars.map((c) => c.box))] ?? null;
  }

  interact(): boolean {
    if (this.current) { this.exit(); return true; }
    const car = this.near();
    if (!car) return false;
    removeSolid(this.host.map, this.host.solids, car.box);
    this.current = car;
    this.noRoomUntil = 0;
    this.host.avatar.setVisible(false).setPosition(car.state.x, car.state.y);
    this.host.avatarLabel.setVisible(false);
    return true;
  }

  private exit(): void {
    const car = this.current;
    if (!car) return;
    const { map, solids, reach, avatar } = this.host;
    car.box = footBox(car.model, car.state.face, car.state);
    addSolid(map, solids, car.box);
    const spot = exitSpot(car.box, car.state.face, (p) => {
      const t = tileAt(map, p.x, p.y - 1);
      return reach.has(t.y * map.width + t.x) && !footBlocked(map, solids, p.x, p.y);
    });
    if (!spot) {
      removeSolid(map, solids, car.box);
      this.noRoomUntil = this.host.scene.time.now + NO_ROOM_MS;
      return;
    }
    car.state.speed = 0;
    this.current = null;
    this.draw(car);
    avatar.setPosition(spot.x, spot.y).setVisible(true);
    this.host.avatarLabel.setVisible(true);
  }

  private pointerInput(): DriveInput {
    const { input, cameras } = this.host.scene;
    const { pointer1, pointer2, mousePointer } = input;
    if (pointer1.isDown && pointer2?.isDown) return { vx: 0, vy: 0 };
    const p = [pointer1, mousePointer].find((q) => q?.isDown && q.getDuration() > HOLD_MS);
    const car = this.current;
    if (!p || !car) return { vx: 0, vy: 0 };
    const w = cameras.main.getWorldPoint(p.x, p.y);
    const dx = w.x - car.state.x;
    const dy = w.y - car.state.y;
    if (Math.hypot(dx, dy) < HOLD_DEADZONE) return { vx: 0, vy: 0 };
    return Math.abs(dx) > Math.abs(dy) ? { vx: Math.sign(dx), vy: 0 } : { vx: 0, vy: Math.sign(dy) };
  }

  reclaim(dtMs: number, blockers: ReadonlySet<Box>, view: Box, occupied: readonly Box[]): void {
    const { map, solids } = this.host;
    const homes = this.cars.map((c) => c.home);
    for (const car of this.cars) {
      const blocking = car !== this.current && blockers.has(car.box);
      const others = [...occupied, ...this.cars.filter((c) => c !== car).map((c) => c.box)];
      const { blockedMs, spot } = reclaimCar(car, blocking, dtMs, view, homes, others);
      car.blockedMs = blockedMs;
      if (!spot) continue;
      removeSolid(map, solids, car.box);
      car.state = { ...spot };
      car.box = footBox(car.model, spot.face, spot);
      addSolid(map, solids, car.box);
      this.draw(car);
    }
  }

  drive(dtMs: number, keys: DriveInput, active: boolean, traffic: readonly Box[], walkers: readonly Pt[]): void {
    const car = this.current;
    if (!car) return;
    const input = !active ? { vx: 0, vy: 0 } : keys.vx !== 0 || keys.vy !== 0 ? keys : this.pointerInput();
    const before = car.state;
    const fits = avoidCars(car.model, before, traffic, (b) => boxOnRoad(this.host.map, this.road, b), walkers.map(footArea));
    car.state = stepCar(car.model, before, input, dtMs, fits);
    car.odo += Math.hypot(car.state.x - before.x, car.state.y - before.y);
    car.box = footBox(car.model, car.state.face, car.state);
    this.host.avatar.setPosition(car.state.x, car.state.y);
    this.draw(car);
  }

  private draw(car: Car): void {
    const { state, model, sprite } = car;
    const base = spriteBase(model, state.face, state);
    const row = this.host.rows[model]?.[state.face] ?? 0;
    sprite.setFrame(row * 2 + (Math.floor(car.odo / WHEEL_PX) % 2)).setPosition(Math.round(base.x), Math.round(base.y)).setDepth(charDepth(this.host.depths, base.y));
  }

  showPrompt(visible: boolean): void {
    const car = this.current ?? this.near();
    const { prompt } = this.host;
    prompt.c.setVisible(visible && !!car);
    if (!car) return;
    prompt.say(carPrompt(!!this.current, this.host.scene.time.now, this.noRoomUntil));
    const b = footBox(car.model, car.state.face, car.state);
    prompt.c.setPosition(Math.round(car.state.x), Math.round(b.y + b.h - car.sprite.displayHeight / 2 - 24));
  }

  tap(p: Pt, heldMs: number): boolean {
    const { c, w, h } = this.host.prompt;
    const onPrompt = c.visible && Math.abs(p.x - c.x) <= (w * c.scaleX) / 2 && p.y <= c.y + 4 && p.y >= c.y - h * c.scaleY - 4;
    if (onPrompt && heldMs <= TAP_MS) return this.interact();
    if (this.current) return true;
    const car = this.near();
    if (!car || nearestBox(p, [car.box], 12) < 0) return false;
    return this.interact();
  }
}
