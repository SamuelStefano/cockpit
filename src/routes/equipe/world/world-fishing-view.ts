import type Phaser from 'phaser';
import type { VillageAudio } from './village-audio';
import { announceCatch, announceMiss } from './fishing-feed';
import { Fishing, fishingTiming, type FishingEvent } from './fishing-logic';
import { fishingSpot, type FishingSpot } from './fishing-spot';
import type { Prompt } from './world-player-cars';
import type { Pt, V2Map } from './world-v2-check';
import type { Face4 } from './world-v2-layout';

export const FISHING_KEY = 'v2-fishing';
export const FISHING_FRAME = { frameWidth: 32, frameHeight: 24 };
const BOBBER = 5;
const BOBBER_DIP = 6;
const BANG = 7;
const TAP_RADIUS = 22;
const ROD = 0x7f4f2c;
const LINE = 0xf6e7cf;
const HAND: Record<Face4, { hand: Pt; tip: Pt }> = {
  down: { hand: { x: 6, y: -18 }, tip: { x: 15, y: -30 } },
  up: { hand: { x: 6, y: -22 }, tip: { x: 13, y: -46 } },
  left: { hand: { x: -6, y: -20 }, tip: { x: -22, y: -38 } },
  right: { hand: { x: 6, y: -20 }, tip: { x: 22, y: -38 } },
};

export interface FishingHost {
  scene: Phaser.Scene;
  map: V2Map;
  avatar: Phaser.GameObjects.Sprite;
  prompt: Prompt;
  depth: number;
  audio: () => VillageAudio | null;
  facing: () => Face4;
  turn: (face: Face4) => void;
}

export class FishingView {
  private clock = 0;
  private readonly game: Fishing;
  private spot: FishingSpot | null = null;
  private from: Pt = { x: 0, y: 0 };
  private offered = false;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly bobber: Phaser.GameObjects.Image;
  private readonly bang: Phaser.GameObjects.Image;

  constructor(private readonly host: FishingHost) {
    this.game = new Fishing(Math.random, () => this.clock, fishingTiming(location.search));
    const { scene, depth } = host;
    this.g = scene.add.graphics().setDepth(depth);
    this.bobber = scene.add.image(0, 0, FISHING_KEY, BOBBER).setDepth(depth).setVisible(false);
    this.bang = scene.add.image(0, 0, FISHING_KEY, BANG).setOrigin(0.5, 1).setDepth(depth + 1).setVisible(false);
  }

  get active(): boolean {
    return this.game.active;
  }

  press(): boolean {
    if (!this.game.active) {
      const { avatar } = this.host;
      const spot = this.offered ? fishingSpot(this.host.map, avatar, this.host.facing()) : null;
      if (!spot) return false;
      this.spot = spot;
      this.from = { x: avatar.x, y: avatar.y };
      this.host.turn(spot.face);
    }
    this.handle(this.game.press());
    return true;
  }

  tap(p: Pt): boolean {
    const { prompt, avatar } = this.host;
    const { c, w, h } = prompt;
    const onPrompt = c.visible && Math.abs(p.x - c.x) <= (w * c.scaleX) / 2 && p.y <= c.y + 4 && p.y >= c.y - h * c.scaleY - 4;
    if (!this.game.active) return onPrompt && this.press();
    const near = (q: Pt): boolean => Math.hypot(p.x - q.x, p.y - q.y) <= TAP_RADIUS;
    if (onPrompt || this.game.state.phase === 'bite' || near({ x: avatar.x, y: avatar.y - 16 }) || near(this.spot!)) return this.press();
    this.cancel();
    return false;
  }

  cancel(): void {
    this.game.cancel();
  }

  step(dtMs: number, moving: boolean): void {
    this.clock += dtMs;
    if (!this.game.active) return;
    const { avatar } = this.host;
    if (moving || Math.hypot(avatar.x - this.from.x, avatar.y - this.from.y) > 1) this.cancel();
    else this.handle(this.game.tick());
  }

  private handle(e: FishingEvent | null): void {
    if (!e) return;
    const audio = this.host.audio();
    if (e.type === 'catch') audio?.fishing(announceCatch(e.fish).length > 0 ? 'unlock' : 'catch');
    else audio?.fishing(e.type);
    if (e.type === 'miss') announceMiss(e.reason === 'early' ? 'Puxou cedo demais.' : 'O peixe escapou.');
  }

  draw(canOffer: boolean, visible: boolean, scale: number): void {
    const { avatar, prompt } = this.host;
    if (!visible) this.cancel();
    const s = this.game.state;
    this.offered = visible && canOffer && !this.game.active;
    const near = this.offered && !!fishingSpot(this.host.map, avatar, this.host.facing());
    prompt.c.setVisible(near || this.game.active);
    if (near || this.game.active) {
      prompt.say(near ? 'E · Pescar' : s.phase === 'bite' ? 'E · Puxar!' : 'Esperando...');
      const below = this.spot && this.game.active && this.spot.face === 'up';
      prompt.c.setPosition(Math.round(avatar.x), Math.round(avatar.y + (below ? 30 : -58)));
    }
    this.g.clear();
    this.bobber.setVisible(this.game.active);
    this.bang.setVisible(s.phase === 'bite').setScale(Math.max(1, scale)).setPosition(Math.round(avatar.x), Math.round(avatar.y - 84));
    if (s.phase === 'idle' || !this.spot) return;
    const { hand, tip } = HAND[this.spot.face];
    const a = { x: avatar.x + hand.x, y: avatar.y + hand.y };
    const b = { x: avatar.x + tip.x, y: avatar.y + tip.y };
    const k = s.phase === 'casting' ? Math.min(1, (this.clock - s.since) / (s.until - s.since)) : 1;
    const bob = s.phase === 'bite' ? 3 + Math.sin(this.clock / 45) * 2 : s.phase === 'waiting' ? Math.sin(this.clock / 280) : 0;
    const x = b.x + (this.spot.x - b.x) * k;
    const y = b.y + (this.spot.y - b.y) * k - Math.sin(Math.PI * k) * 34 + bob;
    this.g.lineStyle(2, ROD, 1).lineBetween(a.x, a.y, b.x, b.y);
    this.g.lineStyle(1, LINE, 0.9).lineBetween(b.x, b.y, x, y - 4);
    this.bobber.setFrame(s.phase === 'bite' ? BOBBER_DIP : BOBBER).setPosition(Math.round(x), Math.round(y));
  }
}
