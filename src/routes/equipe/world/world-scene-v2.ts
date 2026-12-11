import Phaser from 'phaser';
import { stepSpeed, clampSpeed, avatarStep, gaitScale, playerTicks } from './world-speed';
import { DUST_ANCHOR, DUST_FPS, DUST_FRAME, DUST_FRAMES, DUST_POOL, dustAllowed, dustTick, lookahead, surfaceOfProps, stickRuns } from './world-run';
import type { WorldHandle, WorldOptions } from './world-handle';
import type { NpcView, WorldView } from './world-state';
import { isDepartmentId, departmentById, type DepartmentId } from '../../../../shared/departments';
import type { MinimapSnapshot } from './world-minimap';
import { parseFocus, parseSpawn, wheelStep, type CameraMode } from './camera-mode';
import { nudgePills } from './pill-layout';
import { engineMix } from './sound-logic';
import { createVillageAudio, type VillageAudio } from './village-audio';
import { buildRoadGraph, createTraffic, stepTraffic, trafficBoxes, VEHICLE_MODELS, type Traffic } from './world-traffic';
import { PlayerCars, type Prompt } from './world-player-cars';
import { CALL_KEY } from './world-car-call';
import { footArea, overlaps } from './world-car-return';
import { VillageActionsView } from './world-actions-view';
import { PC_LIFT, pcAt, readPcs, type WorldPc } from './world-pcs';
import { SignPlates } from './world-sign-plates';
import { readSigns } from './world-signs';
import { FISHING_FRAME, FISHING_KEY, FishingView } from './world-fishing-view';
import { VEHICLE_FRAME, spriteBase } from './world-vehicle-size';
import { buildSolids, findFootPath, footBlocked, resolveTarget, type Solids } from './world-collision';
import { V2_TILE_LAYERS, objects, propsOf, rectOf, tileOf, type Pt, type V2Map } from './world-v2-check';
import {
  AVATAR_SHEET, animFrames, animKey, botAnim, buildLayout, charDepth, depthsFor, findPathV2, fitZoomV2, frameAt, isTypingTarget,
  pcAnimName, pcState, pickZoom, resolvePlaced, sheetFor, standPoint, stepZoomV2, tileAnimFrame, tileAnimations, tileAt,
  gaitAnim, groundProps, type BotAnim, type BotsMeta, type Face4, type PcState, type Seat, type TileAnim, type V2Depths, type V2Layout,
} from './world-v2-layout';

import type { TeamWallItem } from '../../../../shared/team-wall';
import { wallBays, wallInView } from './world-wall';
import { WallView } from './world-wall-view';
import type { PanelModel } from './world-panel';
import type { HouseOf } from './house-health';
import type { RondaItem } from '../../../../shared/ronda';
import { PanelView } from './world-panel-view';
import type { BoxPowerState } from '../../../components/power/box-power-view';
import { hitPlant, PLANT } from './world-plant';
import { PlantView } from './world-plant-view';

const BASE = import.meta.env.BASE_URL;
const V2 = `${BASE}world/v2/`;
const FONT = 'KenneyMini';
const MAP_KEY = 'v2-map';
const BOTS_KEY = 'v2-bots';
const PC_KEY = 'v2-pc';
const VEH_KEY = 'v2-vehicles';
const VEH_META_KEY = 'v2-vehicles-meta';
const TRAFFIC_SEED = 20260;
const TRAFFIC_COUNT = 9;

const GREEN = 0x3fd17f;
const GREY = 0x8d8a85;
const AMBER = 0xf5a524;
const MEET = 0xa78bfa;
const INK = 0x0a0908;
const PILL = 0x14110f;
const PILL_LINE = 0x39342e;

const BOT_SPEED = 90;
const LIGHTS_ALPHA = 0.5;
const JUMP_MS = 760;
const JUMP_PX = 10;
const TICK_MS = 80;

const asksHuman = (v: NpcView): boolean => v.mode === 'waiting' && !v.meeting;
const modeColor = (m: NpcView['mode'], meeting = false): number => (meeting ? MEET : m === 'working' ? GREEN : m === 'waiting' ? AMBER : GREY);
const sheetTexture = (sheet: string): string => `v2-bot-${sheet}`;
const faceFrom = (dx: number, dy: number): Face4 => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down'));

export async function loadWorldFont(): Promise<void> {
  if (typeof FontFace === 'undefined') return;
  const face = new FontFace(FONT, `url(${BASE}world/kenney-mini-square.ttf)`);
  await face.load();
  document.fonts.add(face);
}

interface PcMeta {
  frames: Record<string, { x: number; y: number; w: number; h: number }>;
  animations?: Record<string, { frames: string[]; fps: number }>;
}

interface Pill {
  c: Phaser.GameObjects.Container;
  text: Phaser.GameObjects.Text;
  g: Phaser.GameObjects.Graphics;
  badge: Phaser.GameObjects.Text | null;
  alert: Phaser.GameObjects.Text | null;
  h: number;
  w: number;
}

interface Bot {
  view: NpcView;
  sprite: Phaser.GameObjects.Sprite;
  pill: Pill;
  sheet: string;
  seat: Seat;
  route: Pt[];
  face: Face4;
  jumpAt: number;
  lift: number;
}

interface Pc { img: Phaser.GameObjects.Image; view: string; bot: string | null; mapState: PcState }
interface AnimatedTile { tile: Phaser.Tilemaps.Tile; anim: TileAnim }

type KeyName = 'W' | 'A' | 'S' | 'D' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'SHIFT';

const TALK_REACH = 28;

class WorldSceneV2 extends Phaser.Scene {
  private readonly opts: WorldOptions & { onError?: () => void };
  private failed = false;
  private mode: CameraMode;
  private recording = false;
  private ready = false;
  private pendingView: WorldView | null = null;
  private raw!: V2Map;
  private meta!: BotsMeta;
  private layout!: V2Layout;
  private solids: Solids = [];
  private depths!: V2Depths;
  private worldW = 0;
  private worldH = 0;
  private bots = new Map<string, Bot>();
  private pills: Pill[] = [];
  private pcs: Pc[] = [];
  private animated: AnimatedTile[] = [];
  private sheetState = new Map<string, 'loading' | 'ready' | 'failed'>();
  private labelScale = 1;
  private avatar!: Phaser.GameObjects.Sprite;
  private avatarPill!: Pill;
  private avatarFace: Face4 = 'down';
  private route: Pt[] = [];
  private marker!: Phaser.GameObjects.Ellipse;
  private keys: Record<KeyName, Phaser.Input.Keyboard.Key> | null = null;
  private downAt = new Map<number, Pt>();
  private pinchDist = 0;
  private pinchRatio = 1;
  private wheelAcc = 0;
  private pinching = false;
  private userZoomed = false;
  private userMoved = false;
  private selecting = false;
  private followId: string | null = null;
  private selected = new Set<string>();
  private rings = new Map<string, Phaser.GameObjects.Ellipse>();
  private lastCelebrate: string[] | null = null;
  private lastTick = 0;
  private flight: Phaser.Tweens.Tween | null = null;
  private wall: WallView | null = null;
  private wallItems: readonly TeamWallItem[] = [];
  private wallSeen = false;
  private panelView: PanelView | null = null;
  private panelModel: PanelModel | null = null;
  private plantView: PlantView | null = null;
  private plantState: BoxPowerState | null = null;
  private houseBoxes: { x: number; y: number; w: number; h: number; department: DepartmentId | null; id: string | null }[] | null = null;
  private speed = 1;
  private traffic: Traffic | null = null;
  private vehicleSprites: Phaser.GameObjects.Sprite[] = [];
  private vehicleRows: Record<string, Record<string, number>> = {};
  private cars: PlayerCars | null = null;
  private actions: VillageActionsView | null = null;
  private actionPrompt: Prompt | null = null;
  private computers: WorldPc[] = [];
  private plates: SignPlates | null = null;
  private fishing: FishingView | null = null;
  private carPrompt: Prompt | null = null;
  private simTime = 0;
  private fpsEl: HTMLDivElement | null = null;
  private fpsFrames = 0;
  private fpsSince = 0;
  private audio: VillageAudio | null = null;

  constructor(opts: WorldOptions & { onError?: () => void }) {
    super('world-v2');
    this.opts = opts;
    this.mode = opts.mode;
  }

  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.opts.onError?.();
  }

  private watchCritical(): void {
    this.load.on('loaderror', (f: { key?: string }) => {
      const k = f.key ?? '';
      if (k === MAP_KEY || k === BOTS_KEY || k === PC_KEY || k.startsWith('v2-ts-')) this.fail();
    });
  }

  preload(): void {
    this.watchCritical();
    this.load.tilemapTiledJSON(MAP_KEY, `${V2}world.tmj`);
    this.load.json(BOTS_KEY, `${V2}bots.json`);
    this.load.json(PC_KEY, `${V2}pc.json`);
    this.load.spritesheet('dust', `${V2}fx/dust.png`, { frameWidth: DUST_FRAME, frameHeight: DUST_FRAME });
    this.load.spritesheet(FISHING_KEY, `${V2}ui/fishing.png`, FISHING_FRAME);
    this.load.json(VEH_META_KEY, `${V2}vehicles.json`);
    this.load.spritesheet(VEH_KEY, `${V2}vehicles.png`, { frameWidth: VEHICLE_FRAME, frameHeight: VEHICLE_FRAME });
  }

  private dust: Phaser.GameObjects.Sprite[] = [];
  private dustNext = 0;
  private lookDir = { x: 0, y: 0 };
  private dustAcc = 0;
  private look = { x: 0, y: 0 };

  private buildDust(): void {
    if (!this.textures.exists('dust')) return;
    this.anims.create({ key: 'dust-run', frames: this.anims.generateFrameNumbers('dust', { start: 0, end: DUST_FRAMES - 1 }), frameRate: DUST_FPS, repeat: 0 });
    for (let i = 0; i < DUST_POOL; i++) {
      const s = this.add.sprite(0, 0, 'dust', 0).setOrigin(DUST_ANCHOR.x / DUST_FRAME, DUST_ANCHOR.y / DUST_FRAME).setVisible(false);
      s.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => s.setVisible(false));
      this.dust.push(s);
    }
  }

  private puff(x: number, y: number, dx: number, dy: number): void {
    const s = this.dust[this.dustNext];
    if (!s) return;
    this.dustNext = (this.dustNext + 1) % this.dust.length;
    s.setPosition(Math.round(x - dx * 4), Math.round(y - dy * 3)).setDepth(charDepth(this.depths, y) - 1).setFlipX(this.dustNext % 2 === 0).setVisible(true).play('dust-run');
    s.anims.timeScale = this.speed;
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setBackgroundColor(INK);
    cam.roundPixels = true;
    const raw = (this.cache.tilemap.get(MAP_KEY) as { data?: V2Map } | undefined)?.data;
    const meta = this.cache.json.get(BOTS_KEY) as BotsMeta | undefined;
    if (this.failed || !raw || !meta) { this.fail(); return; }
    this.raw = raw;
    this.meta = meta;
    for (const ts of raw.tilesets) if (ts.image) this.load.image(`v2-ts-${ts.name}`, `${V2}${ts.image}`);
    this.load.image(PC_KEY, `${V2}pc.png`);
    this.queueSheet(sheetFor(meta, AVATAR_SHEET, AVATAR_SHEET));
    this.load.once('complete', () => {
      if (this.failed) return;
      try { this.build(); } catch { this.fail(); }
    });
    this.load.start();
  }

  private build(): void {
    this.layout = buildLayout(this.raw);
    this.solids = buildSolids(this.raw);
    this.depths = depthsFor(this.raw);
    this.buildTiles();
    this.buildPcs();
    this.buildWall();
    this.buildPanel();
    this.buildPlant();
    this.buildDust();
    if (this.opts.passeio) this.buildTraffic();
    this.buildAvatar();
    this.buildCars();
    this.buildActions();
    if (this.opts.passeio) this.buildFishing();
    this.bindInput();
    this.buildFps();
    this.audio = createVillageAudio();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.dispose());
    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);
    this.scale.on('resize', () => this.onResize());
    this.ready = true;
    this.applyMode();
    if (this.pendingView) this.sync(this.pendingView);
    this.opts.onReady?.();
  }

  sync(view: WorldView): void {
    if (!this.ready) { this.pendingView = view; return; }
    const seats = resolvePlaced(this.layout, view.npcs);
    const live = new Set(view.npcs.map((n) => n.id));
    for (const [id, bot] of this.bots) if (!live.has(id)) this.removeBot(id, bot);
    for (const v of view.npcs) {
      const seat = seats.get(v.id);
      if (seat) this.upsertBot(v, seat);
    }
    if (view.celebrate.length > 0 && view.celebrate !== this.lastCelebrate) for (const id of view.celebrate) this.celebrate(id);
    this.lastCelebrate = view.celebrate;
    this.npcs = view.npcs;
    this.drawPanel();
  }

  private npcs: WorldView['npcs'] = [];

  private buildPanel(): void {
    this.panelView = new PanelView({
      scene: this, map: this.raw, font: FONT, depth: this.depths.labels + 0.5, charDepth: (y) => charDepth(this.depths, y),
      head: (id) => { const b = this.bots.get(id); return b ? { x: b.sprite.x, y: b.sprite.y - this.headOffset() - b.pill.h * this.labelScale - 4 } : null; },
    });
    this.drawPanel();
  }

  setRonda(items: readonly RondaItem[] | null, offline?: ReadonlySet<string>): void {
    this.panelView?.setItems(items, offline);
    this.drawPanel();
  }

  houseOf(): HouseOf {
    return this.panelView?.houseOf(this.npcs) ?? (() => null);
  }

  setPanel(model: PanelModel): void {
    this.panelModel = model;
    this.drawPanel();
  }

  private buildPlant(): void {
    this.plantView = new PlantView(this, FONT, charDepth(this.depths, PLANT.y), this.depths.labels + 0.5);
    this.plantView.set(this.plantState);
  }

  setPlant(state: BoxPowerState | null): void {
    this.plantState = state;
    this.plantView?.set(state);
  }

  private drawPanel(): void {
    if (this.panelModel) this.panelView?.set(this.panelModel, this.npcs);
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.followId = null;
    this.userZoomed = false;
    this.userMoved = false;
    if (this.ready) this.applyMode();
  }

  setSpeed(speed: number): void {
    this.speed = clampSpeed(speed);
    for (const d of this.dust) d.anims.timeScale = this.speed;
  }

  getSpeed(): number {
    return this.speed;
  }

  private setSpeedAndNotify(speed: number): void {
    this.setSpeed(speed);
    this.opts.onSpeedChange?.(this.speed);
  }

  setRecording(recording: boolean): void {
    this.recording = recording;
    if (this.marker) this.marker.setVisible(false);
    if (this.fpsEl) this.fpsEl.style.display = recording ? 'none' : 'block';
  }

  setSelection(selecting: boolean, ids: string[]): void {
    this.selecting = selecting;
    this.selected = new Set(ids);
  }

  private houses(): NonNullable<typeof this.houseBoxes> {
    if (!this.houseBoxes) {
      this.houseBoxes = objects(this.raw).filter((o) => !o.point && propsOf(o).kind === 'house').map((o) => {
        const d = propsOf(o).department;
        const id = propsOf(o).id;
        return { x: o.x, y: o.y, w: o.width, h: o.height, department: isDepartmentId(d) ? d : null, id: typeof id === 'string' ? id : null };
      });
    }
    return this.houseBoxes;
  }

  private houseAt(wx: number, wy: number) {
    return this.houses().find((b) => wx >= b.x && wx < b.x + b.w && wy >= b.y && wy < b.y + b.h);
  }

  private houseDepartmentAt(wx: number, wy: number): DepartmentId | null {
    const h = this.houses().find((b) => wx >= b.x && wx < b.x + b.w && wy >= b.y && wy < b.y + b.h);
    return h?.department ?? null;
  }

  minimap(): MinimapSnapshot {
    const v = this.cameras.main.worldView;
    return {
      worldW: this.worldW,
      worldH: this.worldH,
      houses: this.houses().map((h) => ({ x: h.x, y: h.y, w: h.w, h: h.h, color: departmentById(h.department ?? undefined)?.color ?? '#8d8a85' })),
      bots: [...this.bots.values()].map((b) => ({ x: b.sprite.x, y: b.sprite.y })),
      view: { x: v.x, y: v.y, w: v.width, h: v.height },
    };
  }

  scrollTo(x: number, y: number): void {
    if (this.mode !== 'god') return;
    const cam = this.cameras.main;
    this.stopFlight();
    if (this.followId) this.releaseFollow();
    cam.setScroll(cam.clampX(Math.round(x)), cam.clampY(Math.round(y)));
    this.userMoved = true;
  }

  private stopFlight(): void {
    this.flight?.stop();
    this.flight = null;
  }

  flyTo(id: string): void {
    const b = this.bots.get(id);
    if (!b || !this.ready) return;
    const cam = this.cameras.main;
    this.stopFlight();
    if (this.followId) this.releaseFollow();
    if (cam.zoom < 2) { cam.setZoom(2); this.userZoomed = true; this.applyLabelScale(); }
    const toX = cam.clampX(Math.round(b.sprite.x - cam.width / 2 / cam.zoom));
    const toY = cam.clampY(Math.round(b.sprite.y - cam.height / 2 / cam.zoom));
    const fromX = cam.scrollX;
    const fromY = cam.scrollY;
    this.userMoved = true;
    this.flight = this.tweens.addCounter({
      from: 0, to: 1, duration: 400, ease: 'Sine.easeInOut',
      onUpdate: (t) => { const k = t.getValue() ?? 0; cam.setScroll(fromX + (toX - fromX) * k, fromY + (toY - fromY) * k); },
      onComplete: () => { cam.setScroll(toX, toY); this.flight = null; },
    });
    const ring = this.add.ellipse(b.sprite.x, b.sprite.y - 2, 26, 11, GREEN, 0.3).setStrokeStyle(1, GREEN).setDepth(9999);
    this.tweens.add({ targets: ring, alpha: 0, scaleX: 1.8, scaleY: 1.8, duration: 1400, onComplete: () => ring.destroy() });
  }

  celebrate(id: string): void {
    const b = this.bots.get(id);
    if (!b || !this.ready) return;
    b.jumpAt = this.simTime;
  }

  dispose(): void {
    this.audio?.destroy();
    this.audio = null;
    this.fpsEl?.remove();
    this.fpsEl = null;
  }

  private buildTiles(): void {
    const map = this.make.tilemap({ key: MAP_KEY });
    this.worldW = map.widthInPixels;
    this.worldH = map.heightInPixels;
    const sets: Phaser.Tilemaps.Tileset[] = [];
    for (const ts of this.raw.tilesets) {
      const set = map.addTilesetImage(ts.name, `v2-ts-${ts.name}`);
      if (set) sets.push(set);
    }
    const anims = tileAnimations(this.raw);
    for (const name of V2_TILE_LAYERS) {
      const layer = map.createLayer(name, sets, 0, 0);
      if (!layer) continue;
      layer.setDepth(this.depths.layers[name] ?? 0);
      if (name === 'lights') layer.setBlendMode(Phaser.BlendModes.ADD).setAlpha(LIGHTS_ALPHA);
      layer.forEachTile((tile) => {
        const anim = anims.get(tile.index);
        if (anim) this.animated.push({ tile, anim });
      });
    }
  }

  private buildWall(): void {
    const bays = wallBays(this.raw);
    if (bays.length === 0) return;
    this.wall = new WallView(this, bays, this.depths.layers.furniture_high! + 0.5, FONT);
    this.wall.setItems(this.wallItems);
  }

  setWall(items: readonly TeamWallItem[]): void {
    this.wallItems = items;
    this.wall?.setItems(items);
  }

  private stepWall(now: number): void {
    if (!this.wall) return;
    const v = this.cameras.main.worldView;
    const seen = wallInView(this.wall.bays, { x: v.x, y: v.y, w: v.width, h: v.height });
    if (seen !== this.wallSeen) {
      this.wallSeen = seen;
      this.opts.onWallVisible?.(seen);
    }
    if (seen) this.wall.tick(now);
  }

  // A bot standing behind the wall is hidden by it, so the monitor wins the click.
  private monitorAt(wx: number, wy: number, bot: string | null): string | null {
    const id = this.wall?.hit(wx, wy) ?? null;
    if (!id) return null;
    const front = bot ? this.bots.get(bot) : undefined;
    return front && front.sprite.y > Math.max(...this.wall!.bays.map((b) => b.y + b.h)) + this.raw.tileheight ? null : id;
  }

  private buildTraffic(): void {
    const meta = this.cache.json.get(VEH_META_KEY) as { rows?: Record<string, Record<string, number>> } | undefined;
    if (!meta?.rows || !this.textures.exists(VEH_KEY)) return;
    const roads = objects(this.raw, 'zones').filter((o) => propsOf(o).kind === 'road').map((o) => rectOf(this.raw, o));
    this.vehicleRows = meta.rows;
    this.traffic = createTraffic(buildRoadGraph(roads, this.raw.tilewidth), TRAFFIC_SEED, TRAFFIC_COUNT);
    this.vehicleSprites = this.traffic.vehicles.map(() => this.add.sprite(0, 0, VEH_KEY, 0).setOrigin(0.5, 1));
  }

  private makePrompt(label: string): Prompt {
    const pill = this.makePill(label, null, null);
    return { c: pill.c.setVisible(false), get w() { return pill.w; }, get h() { return pill.h; }, say: (text) => { if (pill.text.text !== text) this.drawPill(pill, text, null, null); } };
  }

  private botFeet(): Pt[] {
    return [...this.bots.values()].map((b) => ({ x: b.sprite.x, y: b.sprite.y }));
  }

  private buildActions(): void {
    const taken = (): Pt[] => [...this.bots.values()].map((b) => b.seat.tile);
    const free = (p: Pt): boolean => {
      const area = footArea(p);
      const others = [...this.botFeet().map(footArea), ...(this.traffic ? trafficBoxes(this.traffic) : [])];
      return !footBlocked(this.raw, this.solids, p.x, p.y) && !others.some((o) => overlaps(o, area));
    };
    this.actionPrompt = this.makePrompt('E · Sentar');
    this.computers = readPcs(this.raw);
    this.plates = new SignPlates(this, readSigns(this.raw), FONT, this.depths.labels - 0.5);
    const use = this.opts.onUsePc;
    this.actions = new VillageActionsView({ computers: use && { list: this.computers, use }, scene: this, map: this.raw, layout: this.layout, avatar: this.avatar, prompt: this.actionPrompt, font: FONT, depth: this.depths.labels + 1, taken, free });
  }

  private buildFishing(): void {
    this.fishing = new FishingView({ scene: this, map: this.raw, avatar: this.avatar, prompt: this.makePrompt('E · Pescar'), depth: this.depths.labels + 1, audio: () => this.audio, facing: () => this.avatarFace, turn: (face) => { this.avatarFace = face; this.route = []; this.marker.setVisible(false); } });
  }

  private stepFishing(dt: number): void {
    const axis = this.mode === 'avatar' ? this.keyAxis() : { vx: 0, vy: 0 };
    this.fishing?.step(dt, axis.vx !== 0 || axis.vy !== 0 || this.route.length > 0);
  }

  private pressInteract(): void {
    if (this.cars?.driving) { this.cars.interact(); return; }
    if (this.fishing?.active) { this.fishing.press(); return; }
    const id = this.botNearAvatar();
    if (id) { this.opts.onOpenBot(id); return; }
    if (!this.actions?.busy && this.cars?.interact()) return;
    if (!this.actions?.interact()) this.fishing?.press();
  }

  callCar(): void {
    if (!this.ready || this.mode !== 'avatar' || !this.cars || this.cars.driving) return;
    this.fishing?.cancel();
    this.cars.call(this.botFeet(), this.traffic ? trafficBoxes(this.traffic) : []);
  }

  private drawPrompts(): void {
    this.plates?.draw(this.cameras.main.zoom, this.labelScale, this.actions?.reading ?? null);
    const on = this.mode === 'avatar' && !this.recording;
    this.cars?.showPrompt(on && (!this.actions?.busy || this.cars.callFailed));
    this.actions?.draw(on && !this.cars?.driving, this.labelScale);
    const bot = !!this.botNearAvatar();
    const taken = !!this.cars?.driving || !!this.carPrompt?.c.visible || !!this.actions?.busy || !!this.actions?.offer() || bot;
    this.fishing?.draw(!taken, on && !this.cars?.driving, this.labelScale);
    if (this.fishing?.active) this.carPrompt?.c.setVisible(false);
    if (this.fishing?.active || this.cars?.driving || this.carPrompt?.c.visible || (!this.actions?.busy && bot)) this.actionPrompt?.c.setVisible(false);
  }

  private buildCars(): void {
    if (!this.traffic) return;
    const prompt = this.makePrompt('E · Dirigir');
    this.carPrompt = prompt;
    this.cars = new PlayerCars({ scene: this, map: this.raw, solids: this.solids, reach: this.layout.reach, depths: this.depths, avatar: this.avatar, avatarLabel: this.avatarPill.c, prompt, texture: VEH_KEY, rows: this.vehicleRows });
  }

  private stepTraffic(dt: number): void {
    if (!this.traffic) return;
    const walkers: Pt[] = [...(this.cars?.driving ? [] : [{ x: this.avatar.x, y: this.avatar.y }]), ...this.botFeet()];
    const cars = stepTraffic(this.traffic, dt, 1, walkers, this.cars?.footprints());
    const view = this.cameras.main.worldView;
    this.cars?.reclaim(dt, this.traffic.blockers, { x: view.x, y: view.y, w: view.width, h: view.height }, [...trafficBoxes(this.traffic), ...walkers.map(footArea)]);
    const own = this.cars?.engineSource();
    this.audio?.engine(engineMix(this.mode === 'avatar' ? this.avatar : { x: view.centerX, y: view.centerY }, own ? [...cars, own] : cars));
    for (const v of cars) {
      const row = this.vehicleRows[VEHICLE_MODELS.includes(v.model) ? v.model : 'hatch']?.[v.face] ?? 0;
      this.vehicleSprites[v.id]!.setFrame(row * 2 + v.wheel).setPosition(Math.round(v.x), Math.round(spriteBase(v.model, v.face, v).y)).setDepth(charDepth(this.depths, spriteBase(v.model, v.face, v).y));
    }
  }

  private buildPcs(): void {
    const meta = this.cache.json.get(PC_KEY) as PcMeta | undefined;
    if (!meta || !this.textures.exists(PC_KEY)) return;
    const tex = this.textures.get(PC_KEY);
    for (const [name, f] of Object.entries(meta.frames)) tex.add(name, 0, f.x, f.y, f.w, f.h);
    for (const o of objects(this.raw)) {
      const p = propsOf(o);
      if (p.kind !== 'pc') continue;
      const t = tileOf(this.raw, o);
      const view = p.view === 'back' ? 'back' : 'front';
      const mapState: PcState = p.state === 'on' ? 'on' : 'off';
      const y = t.y * this.raw.tileheight - PC_LIFT;
      const first = meta.animations?.[pcAnimName(view, mapState)]?.frames[0] ?? `${view}_off`;
      if (!tex.has(first)) continue;
      const img = this.add.image(t.x * this.raw.tilewidth, y, PC_KEY, first).setOrigin(0, 0);
      img.setDepth(charDepth(this.depths, y + img.height - this.raw.tileheight / 2));
      this.pcs.push({ img, view, bot: typeof p.bot === 'string' ? p.bot : null, mapState });
    }
  }

  private tickWorld(now: number): void {
    if (now - this.lastTick < TICK_MS) return;
    this.lastTick = now;
    for (const a of this.animated) {
      const gid = tileAnimFrame(a.anim, now);
      if (a.tile.index !== gid) a.tile.index = gid;
    }
    const meta = this.cache.json.get(PC_KEY) as PcMeta | undefined;
    for (const pc of this.pcs) {
      const owner = pc.bot ? this.bots.get(pc.bot) : undefined;
      const atDesk = !!owner && owner.seat.kind === 'desk' && owner.route.length === 0;
      const state: PcState = pc.bot ? (atDesk ? pcState(owner!.view.mode) : 'off') : pc.mapState;
      const def = meta?.animations?.[pcAnimName(pc.view, state)];
      const frame = def ? frameAt(def.frames, def.fps, now) : undefined;
      if (frame && pc.img.frame.name !== frame && pc.img.texture.has(frame)) pc.img.setFrame(frame);
    }
  }

  private queueSheet(sheet: string): void {
    if (this.sheetState.has(sheet)) return;
    const tex = sheetTexture(sheet);
    if (this.textures.exists(tex)) { this.sheetReady(sheet); return; }
    const def = this.meta.bots[sheet];
    if (!def) { this.sheetState.set(sheet, 'failed'); return; }
    this.sheetState.set(sheet, 'loading');
    this.load.once(`filecomplete-spritesheet-${tex}`, () => this.sheetReady(sheet));
    this.load.on('loaderror', (f: { key?: string }) => { if (f.key === tex) this.sheetState.set(sheet, 'failed'); });
    this.load.spritesheet(tex, `${V2}${def.sheet}`, { frameWidth: this.meta.frame.w, frameHeight: this.meta.frame.h });
  }

  private sheetReady(sheet: string): void {
    this.sheetState.set(sheet, 'ready');
    const tex = sheetTexture(sheet);
    for (const anim of Object.keys(this.meta.animations)) {
      for (const face of this.meta.directions as Face4[]) {
        const key = animKey(sheet, anim, face);
        const f = animFrames(this.meta, anim, face);
        if (!f || this.anims.exists(key)) continue;
        this.anims.create({ key, frames: this.anims.generateFrameNumbers(tex, { start: f.start, end: f.end }), frameRate: f.fps, repeat: -1 });
      }
    }
    for (const b of this.bots.values()) if (b.sheet === sheet) b.sprite.setTexture(tex, 0).setVisible(true);
  }

  private origin(): { x: number; y: number } {
    const f = this.meta.frame;
    return { x: f.origin[0] / f.w, y: f.origin[1] / f.h };
  }

  private play(sprite: Phaser.GameObjects.Sprite, sheet: string, anim: BotAnim, face: Face4): void {
    if (this.sheetState.get(sheet) !== 'ready') return;
    const key = animKey(sheet, anim, face);
    if (this.anims.exists(key)) sprite.play(key, true);
  }

  private makePill(label: string, dot: number | null, badge: string | null, alert = false): Pill {
    const g = this.add.graphics();
    const text = this.add.text(0, 0, label, { fontFamily: `${FONT}, monospace`, fontSize: '16px', color: '#ffffff' }).setOrigin(0, 0.5);
    const c = this.add.container(0, 0, [g, text]).setDepth(this.depths.labels);
    const pill: Pill = { c, text, g, badge: null, alert: null, h: 22, w: 0 };
    this.pills.push(pill);
    this.drawPill(pill, label, dot, badge, alert);
    c.setScale(this.labelScale);
    return pill;
  }

  private drawPill(p: Pill, label: string, dot: number | null, badge: string | null, alert = false): void {
    p.text.setText(label);
    if (alert && !p.alert) {
      p.alert = this.add.text(0, -34, '!', { fontFamily: `${FONT}, monospace`, fontSize: '22px', color: '#fbbf24', stroke: '#0a0908', strokeThickness: 4 }).setOrigin(0.5, 0.5);
      p.c.add(p.alert);
    } else if (!alert && p.alert) {
      p.alert.destroy();
      p.alert = null;
    }
    const pad = 6;
    const h = 22;
    const dotW = dot !== null ? 12 : 0;
    if (badge) {
      if (!p.badge) {
        p.badge = this.add.text(0, 0, badge, { fontFamily: `${FONT}, monospace`, fontSize: '16px', color: '#0a0908' }).setOrigin(0.5, 0.5);
        p.c.add(p.badge);
      }
      p.badge.setText(badge);
    } else if (p.badge) {
      p.badge.destroy();
      p.badge = null;
    }
    const badgeW = p.badge ? Math.max(18, p.badge.width + 8) + 4 : 0;
    const w = pad + p.text.width + pad + dotW + badgeW;
    const ox = -Math.round(w / 2);
    p.g.clear();
    p.g.fillStyle(PILL, 0.92).fillRoundedRect(ox, -h, w, h, h / 2);
    p.g.lineStyle(1, PILL_LINE, 1).strokeRoundedRect(ox + 0.5, -h + 0.5, w - 1, h - 1, h / 2);
    let x = ox + pad;
    if (dot !== null) {
      p.g.fillStyle(dot, 1).fillCircle(x + 4, -h / 2, 4);
      p.g.lineStyle(1, 0x000000, 0.5).strokeCircle(x + 4, -h / 2, 4);
      x += dotW;
    }
    p.text.setPosition(x, -h / 2 + 1);
    if (p.badge) {
      const bw = Math.max(18, p.badge.width + 8);
      const bx = x + p.text.width + 4;
      p.g.fillStyle(GREEN, 1).fillRoundedRect(bx, -h + 3, bw, h - 6, (h - 6) / 2);
      p.badge.setPosition(bx + bw / 2, -h / 2 + 1);
    }
    p.h = h;
    p.w = w;
  }

  private applyLabelScale(): void {
    const s = 1 / Math.max(1, this.cameras.main.zoom);
    if (Math.abs(s - this.labelScale) < 0.001) return;
    this.labelScale = s;
    for (const p of this.pills) p.c.setScale(s);
  }

  private headOffset(): number {
    return this.meta.frame.origin[1] + 2;
  }

  private upsertBot(v: NpcView, seat: Seat): void {
    let b = this.bots.get(v.id);
    if (!b) {
      const sheet = sheetFor(this.meta, v.sprite, v.id);
      this.queueSheet(sheet);
      const ready = this.sheetState.get(sheet) === 'ready';
      const o = this.origin();
      const sprite = this.add.sprite(seat.x, seat.y, sheetTexture(ready ? sheet : sheetFor(this.meta, AVATAR_SHEET, AVATAR_SHEET)), 0).setOrigin(o.x, o.y).setVisible(ready);
      const pill = this.makePill(v.name, modeColor(v.mode, v.meeting), v.badge, asksHuman(v));
      b = { view: v, sprite, pill, sheet, seat, route: [], face: seat.face, jumpAt: -1e9, lift: 0 };
      this.bots.set(v.id, b);
      if (!this.load.isLoading()) this.load.start();
    } else if (b.seat.tile.x !== seat.tile.x || b.seat.tile.y !== seat.tile.y) {
      const from = tileAt(this.raw, b.sprite.x, b.sprite.y - 1);
      b.route = seat.entry ? [...findPathV2(this.raw, this.layout.blocked, from, seat.entry), seat.tile] : findPathV2(this.raw, this.layout.blocked, from, seat.tile);
    }
    b.view = v;
    b.seat = seat;
    this.drawPill(b.pill, v.name, modeColor(v.mode, v.meeting), v.badge, asksHuman(v));
  }

  private removeBot(id: string, b: Bot): void {
    this.pills = this.pills.filter((p) => p !== b.pill);
    b.pill.c.destroy();
    b.sprite.destroy();
    this.bots.delete(id);
  }

  private stepBots(dt: number): void {
    const now = this.simTime;
    for (const b of this.bots.values()) {
      const sp = b.sprite;
      const next = b.route[0];
      let anim: BotAnim;
      if (next) {
        const last = b.route.length === 1;
        const t = last ? b.seat : standPoint(this.raw, next);
        const dx = t.x - sp.x;
        const dy = t.y - sp.y;
        const dist = Math.hypot(dx, dy);
        const step = Math.min(dist, (BOT_SPEED * dt) / 1000);
        if (dist <= step + 0.001) { sp.setPosition(t.x, t.y); b.route.shift(); } else { sp.x += (dx / dist) * step; sp.y += (dy / dist) * step; b.face = faceFrom(dx, dy); }
        anim = 'walk';
      } else {
        sp.setPosition(b.seat.x, b.seat.y);
        b.face = b.seat.face;
        anim = botAnim(b.view.mode, b.seat, b.view.moderator === true);
      }
      const jk = (now - b.jumpAt) / JUMP_MS;
      const jumping = jk >= 0 && jk < 1;
      b.lift = jumping ? Math.sin(jk * Math.PI) * JUMP_PX : 0;
      if (jumping) this.play(sp, b.sheet, 'celebrate', 'down');
      else this.play(sp, b.sheet, anim, b.face);
      sp.anims.timeScale = 1;
      const o = this.origin();
      sp.setOrigin(o.x, o.y + b.lift / this.meta.frame.h);
      sp.setDepth(charDepth(this.depths, sp.y));
    }
  }

  private layoutPills(): void {
    const head = this.headOffset();
    const boxes = [...this.bots.values()].map((b) => ({
      id: b.view.id, x: b.sprite.x, y: b.sprite.y - head - (b.pill.h * this.labelScale) / 2, w: b.pill.w * this.labelScale, h: b.pill.h * this.labelScale,
    }));
    const lifts = nudgePills([...(this.panelView?.layout(this.labelScale) ?? []), ...boxes]);
    for (const b of this.bots.values()) {
      const o = lifts.get(b.view.id);
      b.pill.c.setPosition(Math.round(b.sprite.x + (o?.dx ?? 0)), Math.round(b.sprite.y - head - b.lift + (o?.dy ?? 0)));
    }
    this.avatarPill.c.setPosition(Math.round(this.avatar.x), Math.round(this.avatar.y - head));
  }

  private placeRings(): void {
    for (const [id, r] of this.rings) if (!this.selected.has(id) || !this.bots.has(id)) { r.destroy(); this.rings.delete(id); }
    for (const id of this.selected) {
      const b = this.bots.get(id);
      if (!b) continue;
      let r = this.rings.get(id);
      if (!r) { r = this.add.ellipse(0, 0, 24, 10, MEET, 0.35).setStrokeStyle(1, MEET); this.rings.set(id, r); }
      r.setPosition(Math.round(b.sprite.x), Math.round(b.sprite.y) - 1).setDepth(b.sprite.depth - 0.5);
    }
  }

  private buildAvatar(): void {
    const f = standPoint(this.raw, parseSpawn(location.search) ?? this.layout.spawn);
    const sheet = sheetFor(this.meta, AVATAR_SHEET, AVATAR_SHEET);
    const o = this.origin();
    const tex = sheetTexture(sheet);
    this.avatar = this.add.sprite(f.x, f.y, this.textures.exists(tex) ? tex : '__MISSING', 0).setOrigin(o.x, o.y).setDepth(charDepth(this.depths, f.y));
    this.avatarPill = this.makePill('Deck', GREEN, null);
    this.marker = this.add.ellipse(0, 0, 20, 9, GREEN, 0.5).setStrokeStyle(1, GREEN).setDepth(this.depths.layers.furniture_low! + 0.5).setVisible(false);
  }

  private bindInput(): void {
    const kb = this.input.keyboard;
    if (kb) {
      const k = (c: string): Phaser.Input.Keyboard.Key => kb.addKey(c, false);
      kb.addKey('E', false).on('down', () => { if (!isTypingTarget(document.activeElement as HTMLElement | null) && this.mode === 'avatar') this.pressInteract(); });
      if (this.opts.passeio) kb.addKey(CALL_KEY, false).on('down', (_key: unknown, e: KeyboardEvent) => { if (!isTypingTarget(document.activeElement as HTMLElement | null) && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) this.callCar(); });
      const shift = (dir: 1 | -1): void => { if (!isTypingTarget(document.activeElement as HTMLElement | null)) this.setSpeedAndNotify(stepSpeed(this.speed, dir)); };
      kb.addKey('OPEN_BRACKET', false).on('down', () => shift(-1));
      kb.addKey('CLOSED_BRACKET', false).on('down', () => shift(1));
      this.keys = { W: k('W'), A: k('A'), S: k('S'), D: k('D'), UP: k('UP'), DOWN: k('DOWN'), LEFT: k('LEFT'), RIGHT: k('RIGHT'), SHIFT: k('SHIFT') };
    }
    this.input.addPointer(1);
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.downAt.set(p.id, { x: p.x, y: p.y });
      this.stopFlight();
      if (p.rightButtonDown() && this.mode === 'avatar') this.moveTo(p.worldX, p.worldY);
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.mode !== 'god' || !p.isDown || p.rightButtonDown() || this.pinching) return;
      if (this.followId) this.releaseFollow();
      const cam = this.cameras.main;
      cam.setScroll(cam.clampX(cam.scrollX - (p.x - p.prevPosition.x) / cam.zoom), cam.clampY(cam.scrollY - (p.y - p.prevPosition.y) / cam.zoom));
      this.userMoved = true;
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      const d = this.downAt.get(p.id);
      this.downAt.delete(p.id);
      if (!d || this.pinching || p.rightButtonReleased()) return;
      if (Math.hypot(p.x - d.x, p.y - d.y) > 8) return;
      p.updateWorldPoint(this.cameras.main);
      if (!this.cars?.driving && this.panelView?.hitCarrier(p.worldX, p.worldY, this.labelScale)) { this.opts.onOpenCarrier?.(); return; }
      if (!this.cars?.driving && this.plantState && hitPlant({ x: p.worldX, y: p.worldY })) { this.opts.onOpenPlant?.(); return; }
      if (this.mode === 'avatar' && !this.cars?.driving && this.fishing?.tap({ x: p.worldX, y: p.worldY })) return;
      if (this.mode === 'avatar' && !this.cars?.driving && this.actions?.pointer({ x: p.worldX, y: p.worldY }, p.getDuration())) return;
      if (this.mode === 'avatar' && !this.actions?.seat && this.cars?.tap({ x: p.worldX, y: p.worldY }, p.getDuration())) return;
      const bot = this.botAt(p.worldX, p.worldY);
      const hit = this.monitorAt(p.worldX, p.worldY, bot) ?? bot;
      if (hit) { if (this.selecting) this.opts.onToggleBot(hit); else this.opts.onOpenBot(hit); return; }
      if (!this.selecting && !this.recording && !this.cars?.driving && pcAt({ x: p.worldX, y: p.worldY }, this.computers)) { this.opts.onUsePc?.(); return; }
      if (this.mode === 'god') {
        const box = this.houseAt(p.worldX, p.worldY);
        if (box?.id && this.panelView?.healthOf(box.id)?.count) { this.opts.onOpenHouseRonda?.(box.id); return; }
        const dept = this.houseDepartmentAt(p.worldX, p.worldY);
        if (dept) { this.opts.onOpenHouse?.(dept); return; }
      }
      if (this.mode === 'avatar') this.moveTo(p.worldX, p.worldY);
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.wheelAcc += dy;
      if (Math.abs(this.wheelAcc) < 40) return;
      const dir = wheelStep(this.wheelAcc);
      this.wheelAcc = 0;
      this.stepCameraZoom(dir);
    });
  }

  screenPos(id: string): { x: number; y: number; w: number; h: number } | null {
    const b = this.bots.get(id);
    if (!b) return null;
    const c = this.cameras.main;
    return { x: (b.sprite.x - c.worldView.x) * c.zoom, y: (b.sprite.y - c.worldView.y) * c.zoom, w: c.width, h: c.height };
  }

  private botNearAvatar(): string | null {
    let best: string | null = null;
    let bestD = TALK_REACH;
    for (const [id, b] of this.bots) {
      const d = Math.hypot(b.sprite.x - this.avatar.x, b.sprite.y - this.avatar.y);
      if (d <= bestD) { best = id; bestD = d; }
    }
    return best;
  }

  follow(id: string | null): void {
    const b = id ? this.bots.get(id) : undefined;
    this.followId = b ? id : null;
    if (!this.ready) return;
    if (b) this.cameras.main.startFollow(b.sprite, true, 0.15, 0.15);
    else this.releaseFollow();
  }

  private releaseFollow(): void {
    this.followId = null;
    if (this.mode === 'avatar') this.cameras.main.startFollow(this.avatar, true, 0.15, 0.15);
    else this.cameras.main.stopFollow();
  }

  private stepCameraZoom(dir: number): void {
    const cam = this.cameras.main;
    const z = stepZoomV2(cam.zoom, dir);
    if (z === cam.zoom) return;
    this.userZoomed = true;
    cam.setZoom(z);
    if (this.mode === 'god') cam.setScroll(cam.clampX(cam.scrollX), cam.clampY(cam.scrollY));
    this.applyLabelScale();
  }

  private botAt(wx: number, wy: number): string | null {
    const halfW = this.meta.frame.w / 2 - 4;
    const top = this.meta.frame.origin[1];
    let best: string | null = null;
    let bestD = Infinity;
    for (const [id, b] of this.bots) {
      const x = b.sprite.x;
      const y = b.sprite.y;
      if (Math.abs(wx - x) > halfW || wy < y - top || wy > y + 4) continue;
      const d = Math.hypot(wx - x, wy - (y - top / 2));
      if (d < bestD) { best = id; bestD = d; }
    }
    return best;
  }

  private moveTo(wx: number, wy: number): void {
    if (this.cars?.driving) return;
    this.actions?.stand();
    this.fishing?.cancel();
    const to = resolveTarget(this.raw, this.solids, this.layout.reach, { x: wx, y: wy });
    const path = to ? findFootPath(this.raw, this.solids, { x: this.avatar.x, y: this.avatar.y }, to) : [];
    if (path.length === 0) return;
    this.route = path;
    const end = path[path.length - 1]!;
    if (!this.recording) this.marker.setPosition(end.x, end.y - 2).setVisible(true);
  }

  private stick = { x: 0, y: 0 };
  private stickDriven = false;

  setStick(x: number, y: number): void {
    const len = Math.hypot(x, y);
    const k = len > 1 ? 1 / len : 1;
    this.stick = { x: x * k, y: y * k };
  }

  private keyAxis(): { vx: number; vy: number } {
    const k = this.keys;
    if (!k || !this.opts.walkKeys?.() || isTypingTarget(document.activeElement as HTMLElement | null)) return { vx: 0, vy: 0 };
    const kx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    const ky = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    this.stickDriven = false;
    if (kx === 0 && ky === 0 && (this.stick.x !== 0 || this.stick.y !== 0)) { this.stickDriven = true; return { vx: this.stick.x, vy: this.stick.y }; }
    return {
      vx: (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0),
      vy: (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0),
    };
  }

  private stepAvatar(dt: number): void {
    const a = this.avatar;
    const sheet = sheetFor(this.meta, AVATAR_SHEET, AVATAR_SHEET);
    let { vx, vy } = this.mode === 'avatar' ? this.keyAxis() : { vx: 0, vy: 0 };
    if (this.cars?.driving) {
      if ((vx !== 0 || vy !== 0) && this.followId) this.releaseFollow();
      this.route = [];
      this.marker.setVisible(false);
      this.lookDir = { x: 0, y: 0 };
      this.cars.drive(dt, { vx, vy }, this.mode === 'avatar', this.traffic ? trafficBoxes(this.traffic) : [], this.botFeet());
      return;
    }
    if (this.actions?.seat) {
      if (vx === 0 && vy === 0) {
        this.audio?.walk(0, false);
        this.lookDir = { x: 0, y: 0 };
        this.play(a, sheet, 'sit', this.actions.seat.face);
        a.setDepth(charDepth(this.depths, a.y));
        return;
      }
      this.actions.stand();
    }
    const keyed = vx !== 0 || vy !== 0;
        const running = keyed && ((!!this.keys?.SHIFT.isDown && !isTypingTarget(document.activeElement as HTMLElement | null)) || (this.stickDriven && stickRuns(Math.hypot(this.stick.x, this.stick.y))));
    const step = avatarStep(dt, running);
    let routed = false;
    if (vx !== 0 || vy !== 0) {
      if (this.followId) this.releaseFollow();
      this.route = [];
      this.marker.setVisible(false);
    } else if (this.route.length > 0) {
      const t = this.route[0]!;
      const dx = t.x - a.x;
      const dy = t.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= Math.max(1, step)) {
        a.setPosition(t.x, t.y);
        this.route.shift();
        if (this.route.length === 0) this.marker.setVisible(false);
      } else { vx = dx / dist; vy = dy / dist; routed = true; }
    }
    if (vx !== 0 || vy !== 0) {
      const len = Math.hypot(vx, vy);
      const nx = a.x + (vx / len) * step;
      const ny = a.y + (vy / len) * step;
      const px = a.x;
      const py = a.y;
      if (routed) { a.x = nx; a.y = ny; } else {
        if (!footBlocked(this.raw, this.solids, nx, a.y)) a.x = nx;
        if (!footBlocked(this.raw, this.solids, a.x, ny)) a.y = ny;
      }
      this.avatarFace = faceFrom(vx, vy);
      const moved = a.x !== px || a.y !== py;
      this.audio?.walk(Math.hypot(a.x - px, a.y - py), running);
      const gait = gaitAnim(this.meta, running);
      this.play(a, sheet, moved ? gait.anim : 'idle', this.avatarFace);
      a.anims.timeScale = moved ? gait.scale * gaitScale(this.speed) : 1;
      const dusty = dustAllowed(surfaceOfProps(groundProps(this.raw, a.x, a.y - 1)));
      const t = dustTick(this.dustAcc, dt, running && moved && dusty);
      this.dustAcc = t.acc;
      for (let i = 0; i < t.count; i++) this.puff(a.x, a.y, vx / len, vy / len);
      this.lookDir = running && moved ? { x: vx / len, y: vy / len } : { x: 0, y: 0 };
    } else {
      a.anims.timeScale = 1;
      this.audio?.walk(0, false);
      this.dustAcc = 0;
      this.lookDir = { x: 0, y: 0 };
      this.play(a, sheet, 'idle', this.avatarFace);
    }
    a.setDepth(charDepth(this.depths, a.y));
  }

  private stepLook(dt: number): void {
    if (this.mode !== 'avatar') return;
    this.look = lookahead(this.look, this.lookDir.x, this.lookDir.y, dt);
    this.cameras.main.setFollowOffset(-this.look.x, -this.look.y);
  }

  private onResize(): void {
    if (!this.ready) return;
    const cam = this.cameras.main;
    if (!this.userZoomed) cam.setZoom(this.defaultZoom());
    if (this.mode === 'god') {
      if (this.userMoved) cam.setScroll(cam.clampX(cam.scrollX), cam.clampY(cam.scrollY));
      else this.centerGod();
    }
    this.applyLabelScale();
  }

  private defaultZoom(): number {
    const cam = this.cameras.main;
    if (this.mode === 'god') return fitZoomV2(cam.width, cam.height, this.worldW, this.worldH);
    return pickZoom(cam.width, cam.height, this.raw.tilewidth);
  }

  private centerGod(): void {
    const c = standPoint(this.raw, this.layout.center);
    this.cameras.main.centerOn(c.x, c.y);
  }

  private applyMode(): void {
    const cam = this.cameras.main;
    cam.setZoom(this.defaultZoom());
    if (this.mode === 'god') {
      cam.stopFollow();
      this.route = [];
      this.marker.setVisible(false);
      this.centerGod();
      const focus = parseFocus(location.search);
      const house = focus ? objects(this.raw).find((o) => !o.point && propsOf(o).id === focus.house) : undefined;
      if (focus && house) {
        const r = rectOf(this.raw, house);
        cam.setZoom(stepZoomV2(focus.zoom, 0));
        cam.centerOn((r.x + r.w / 2) * this.raw.tilewidth, (r.y + r.h / 2) * this.raw.tileheight);
        this.userMoved = true;
        this.userZoomed = true;
      }
    } else {
      cam.startFollow(this.avatar, true, 0.15, 0.15);
    }
    this.applyLabelScale();
  }

  private buildFps(): void {
    if (new URLSearchParams(location.search).get('fps') !== '1') return;
    const el = document.createElement('div');
    el.setAttribute('data-world-fps', '');
    el.style.cssText = 'position:absolute;right:8px;bottom:8px;z-index:5;padding:2px 6px;border-radius:4px;background:rgba(10,9,8,.75);color:#3fd17f;font:11px monospace;pointer-events:none';
    el.textContent = '-- fps';
    this.opts.parent.appendChild(el);
    this.fpsEl = el;
    this.fpsSince = performance.now();
  }

  private stepFps(): void {
    if (!this.fpsEl) return;
    this.fpsFrames++;
    const now = performance.now();
    const span = now - this.fpsSince;
    if (span < 500) return;
    this.fpsEl.textContent = `${Math.round((this.fpsFrames * 1000) / span)} fps`;
    this.fpsFrames = 0;
    this.fpsSince = now;
  }

  update(time: number, dt: number): void {
    this.stepLook(dt);
    if (!this.ready) return;
    this.simTime += dt;
    for (const tick of playerTicks(dt, this.speed)) this.stepAvatar(tick);
    this.stepFishing(dt);
    this.stepBots(dt);
    this.stepTraffic(dt);
    this.drawPrompts();
    this.tickWorld(this.simTime);
    this.stepWall(time);
    this.applyLabelScale();
    this.layoutPills();
    this.placeRings();
    this.pinch();
    this.stepFps();
  }

  private pinch(): void {
    const { pointer1: p1, pointer2: p2 } = this.input;
    if (p1.isDown && p2.isDown) {
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      this.pinching = true;
      if (this.pinchDist > 0) {
        this.pinchRatio *= d / this.pinchDist;
        if (this.pinchRatio > 1.3) { this.stepCameraZoom(1); this.pinchRatio = 1; }
        else if (this.pinchRatio < 0.77) { this.stepCameraZoom(-1); this.pinchRatio = 1; }
      }
      this.pinchDist = d;
    } else {
      this.pinchDist = 0;
      this.pinchRatio = 1;
      if (!p1.isDown && !p2.isDown) this.pinching = false;
    }
  }
}

export function createWorldV2(opts: WorldOptions & { onError?: () => void }): WorldHandle {
  const scene = new WorldSceneV2(opts);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: opts.parent,
    backgroundColor: '#0a0908',
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    banner: false,
    disableContextMenu: true,
    scale: { mode: Phaser.Scale.RESIZE, width: opts.parent.clientWidth || 800, height: opts.parent.clientHeight || 600 },
    input: { activePointers: 2 },
    scene,
  });
  return {
    update: (view) => scene.sync(view),
    setMode: (m) => scene.setMode(m),
    setRecording: (r) => scene.setRecording(r),
    setSpeed: (s) => scene.setSpeed(s),
    getSpeed: () => scene.getSpeed(),
    setSelection: (s, ids) => scene.setSelection(s, ids),
    follow: (id) => scene.follow(id),
    screenPos: (id) => scene.screenPos(id),
    celebrate: (id) => scene.celebrate(id),
    setStick: (x, y) => scene.setStick(x, y),
    callCar: () => scene.callCar(),
    flyTo: (id) => scene.flyTo(id),
    scrollTo: (x, y) => scene.scrollTo(x, y),
    minimap: () => scene.minimap(),
    setWall: (items) => scene.setWall(items),
    setPanel: (model) => scene.setPanel(model),
    setRonda: (items, offline) => scene.setRonda(items, offline),
    houseOf: () => scene.houseOf(),
    setPlant: (state) => scene.setPlant(state),
    refresh: () => game.scale.refresh(),
    destroy: () => { scene.dispose(); game.destroy(true); },
  };
}
