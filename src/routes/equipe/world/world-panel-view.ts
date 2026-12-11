import type Phaser from 'phaser';
import type { RondaItem } from '../../../../shared/ronda';
import { healthOfHouse, houseResolver, houseTag, projectHealth, withOfflineHouses, type HealthTone, type HouseHealth, type HouseOf } from './house-health';
import { nudgePills, type PillBox } from './pill-layout';
import { houseBalloons, type Balloon, type PanelModel } from './world-panel';
import type { NpcView } from './world-state';
import { objects, propsOf, type Pt, type V2Map } from './world-v2-check';

const CLOCK: Pt = { x: 1568, y: 848 };
const GATE: Pt = { x: 1552, y: 1226 };
const CARRIER: Pt = { x: 1640, y: 1226 };
const INK = 0x0a0908;
const PAPER = 0xfff4d6;
const WOOD = 0x8a5a36;
const RED = 0xe0454f;
const GREEN = 0x3fd17f;
const AMBER = 0xf5a524;
const GREY = 0x8d8a85;
const CARRIER_HIT = 24;
const BALLOON_H = 22;

const BALLOON_STYLE: Record<Balloon['kind'], { fill: number; ink: string; mark: string }> = {
  asking: { fill: AMBER, ink: '#0a0908', mark: '?' },
  blocked: { fill: RED, ink: '#ffffff', mark: '!' },
  working: { fill: GREEN, ink: '#0a0908', mark: '>' },
};

const TONE_STYLE: Record<HealthTone, { fill: number; ink: string }> = {
  green: { fill: GREEN, ink: '#0a0908' },
  amber: { fill: AMBER, ink: '#0a0908' },
  red: { fill: RED, ink: '#ffffff' },
  unknown: { fill: GREY, ink: '#0a0908' },
};

interface Tag { c: Phaser.GameObjects.Container; w: number; h: number; anchor: () => Pt | null; bot: boolean; key: string }

export interface PanelViewOptions {
  scene: Phaser.Scene;
  map: V2Map;
  font: string;
  depth: number;
  charDepth: (y: number) => number;
  head: (bot: string) => Pt | null;
}

export class PanelView {
  private readonly clock: Phaser.GameObjects.Graphics;
  private readonly gate: Phaser.GameObjects.Graphics;
  private readonly carrier: Phaser.GameObjects.Graphics;
  private readonly houses: Map<string, Pt>;
  private fixed: Tag[] = [];
  private balloons: Tag[] = [];
  private healthTags: Tag[] = [];
  private items: readonly RondaItem[] | null = null;
  private health: Record<string, HouseHealth> | null = null;
  private carrierOn = false;
  private drawn = '';

  constructor(private readonly o: PanelViewOptions) {
    this.clock = o.scene.add.graphics().setDepth(o.charDepth(CLOCK.y));
    this.gate = o.scene.add.graphics().setDepth(o.charDepth(GATE.y));
    this.carrier = o.scene.add.graphics().setDepth(o.charDepth(CARRIER.y));
    this.houses = new Map(objects(o.map).flatMap((h) => {
      const p = propsOf(h);
      return p.kind === 'house' && typeof p.id === 'string' ? [[p.id, { x: h.x + h.width / 2, y: h.y - 2 }] as const] : [];
    }));
  }

  private offline: ReadonlySet<string> = new Set();

  setItems(items: readonly RondaItem[] | null, offline: ReadonlySet<string> = new Set()): void {
    this.items = items;
    this.offline = offline;
  }

  houseOf(npcs: readonly NpcView[]): HouseOf {
    return houseResolver(npcs, new Set(this.houses.keys()));
  }

  healthOf(id: string): HouseHealth | undefined {
    return this.health?.[id];
  }

  set(model: PanelModel, npcs: readonly NpcView[]): void {
    const balloons = houseBalloons(model.houses, npcs, new Set(this.houses.keys()));
    const health = withOfflineHouses(projectHealth(this.items, this.houseOf(npcs)), npcs.map((n) => n.id), this.houseOf(npcs), this.offline);
    const key = JSON.stringify([model.clock, model.gate, model.carrier?.count ?? null, balloons, health]);
    if (key === this.drawn) return;
    this.drawn = key;
    this.health = health;
    for (const t of [...this.fixed, ...this.balloons, ...this.healthTags]) t.c.destroy();
    this.fixed = [];
    this.balloons = [];
    this.healthTags = [];
    for (const [id, at] of this.houses) {
      const h = healthOfHouse(health, id);
      const s = TONE_STYLE[h.tone];
      this.healthTags.push(this.tag(`health:${id}`, [houseTag(h)], s.fill, s.ink, () => ({ x: at.x + 46, y: at.y + 6 }), 'down'));
    }
    this.drawClock(model.clock);
    this.drawGate(model.gate);
    this.drawCarrier(model.carrier?.count ?? null);
    for (const b of balloons) {
      const house = b.house ? this.houses.get(b.house) : undefined;
      const s = BALLOON_STYLE[b.kind];
      this.balloons.push(this.tag(b.key, [`${s.mark} ${b.text}`], s.fill, s.ink, house ? () => house : () => this.o.head(b.bot), 'up', !house));
    }
  }

  layout(scale: number): PillBox[] {
    const box = (t: Tag, at: Pt, up: boolean): PillBox => ({ id: t.key, x: at.x, y: at.y + ((up ? -1 : 1) * t.h * scale) / 2, w: t.w * scale, h: t.h * scale });
    const still: PillBox[] = [];
    for (const t of this.fixed) {
      const at = t.anchor()!;
      t.c.setScale(scale).setPosition(Math.round(at.x), Math.round(at.y));
      still.push({ ...box(t, at, t.key === 'carrier'), fixed: true });
    }
    for (const t of this.healthTags) { const at = t.anchor()!; t.c.setScale(scale).setPosition(Math.round(at.x), Math.round(at.y)); }
    const placed = this.balloons.flatMap((t) => { const at = t.anchor(); t.c.setVisible(!!at); return at ? [{ t, at }] : []; });
    for (const { t, at } of placed) if (!t.bot) still.push({ ...box(t, at, true), fixed: true });
    const moved = nudgePills([...still, ...placed.filter((p) => p.t.bot).map((p) => box(p.t, p.at, true))]);
    for (const { t, at } of placed) {
      const d = moved.get(t.key);
      const x = at.x + (t.bot ? d?.dx ?? 0 : 0);
      const y = at.y + (t.bot ? d?.dy ?? 0 : 0);
      t.c.setScale(scale).setPosition(Math.round(x), Math.round(y));
      if (t.bot) still.push({ ...box(t, { x, y }, true), fixed: true });
    }
    return still;
  }

  hitCarrier(x: number, y: number, scale: number): boolean {
    if (!this.carrierOn) return false;
    const reach = CARRIER_HIT * Math.max(1, scale);
    return Math.abs(x - CARRIER.x) <= reach && y >= CARRIER.y - 52 && y <= CARRIER.y + 10;
  }

  private tag(key: string, lines: string[], fill: number, ink: string, anchor: () => Pt | null, grow: 'up' | 'down', bot = false): Tag {
    const { scene, font } = this.o;
    const texts = lines.map((l) => scene.add.text(0, 0, l, { fontFamily: `${font}, monospace`, fontSize: '16px', color: ink }).setOrigin(0.5, 0.5));
    const w = Math.round(Math.max(...texts.map((t) => t.width)) + 14);
    const h = BALLOON_H + (lines.length - 1) * 16;
    const top = grow === 'up' ? -h : 0;
    const g = scene.add.graphics();
    g.fillStyle(INK, 1).fillRoundedRect(-w / 2 - 1, top - 1, w + 2, h + 2, 7);
    g.fillStyle(fill, 1).fillRoundedRect(-w / 2, top, w, h, 6);
    if (grow === 'up') g.fillStyle(fill, 1).fillTriangle(-4, -1, 4, -1, 0, 5);
    texts.forEach((t, i) => t.setPosition(0, top + 12 + i * 16));
    const c = scene.add.container(0, 0, [g, ...texts]).setDepth(this.o.depth);
    return { c, w, h, anchor, bot, key };
  }

  private drawClock(m: PanelModel['clock']): void {
    const g = this.clock.clear();
    const { x, y } = CLOCK;
    const cy = y - 44;
    const rim = m.tone === 'stopped' ? RED : m.tone === 'running' ? WOOD : GREY;
    g.fillStyle(INK, 0.25).fillEllipse(x, y, 30, 8);
    g.fillStyle(INK, 1).fillRect(x - 5, cy, 10, 44).fillRect(x - 11, y - 5, 22, 6);
    g.fillStyle(rim, 1).fillRect(x - 3, cy, 6, 42).fillRect(x - 9, y - 4, 18, 4);
    g.fillStyle(INK, 1).fillCircle(x, cy, 21);
    g.fillStyle(rim, 1).fillCircle(x, cy, 19);
    g.fillStyle(m.tone === 'stopped' ? 0xffd0d0 : m.tone === 'running' ? PAPER : 0xc9c6c0, 1).fillCircle(x, cy, 15);
    for (let i = 0; i < 4; i++) g.fillStyle(INK, 1).fillRect(x + [0, 12, 0, -12][i]! - 1, cy + [-12, 0, 12, 0][i]! - 1, 2, 2);
    if (m.minutes !== null) {
      const hand = (turn: number, len: number, width: number): void => {
        const a = turn * Math.PI * 2 - Math.PI / 2;
        g.lineStyle(width, m.tone === 'stopped' ? 0xa01828 : INK, 1).lineBetween(x, cy, x + Math.cos(a) * len, cy + Math.sin(a) * len);
      };
      hand((m.minutes % 720) / 720, 7, 3);
      hand((m.minutes % 60) / 60, 12, 2);
    }
    const stopped = m.tone === 'stopped';
    this.fixed.push(this.tag('clock', [m.label, ...(m.note ? [m.note] : [])], stopped ? RED : 0x14110f, '#ffffff', () => ({ x, y: y + 4 }), 'down'));
  }

  private drawGate(m: PanelModel['gate']): void {
    const g = this.gate.clear();
    const { x, y } = GATE;
    for (const px of [x - 38, x + 30]) {
      g.fillStyle(INK, 1).fillRect(px - 1, y - 35, 10, 36);
      g.fillStyle(WOOD, 1).fillRect(px, y - 34, 8, 34);
    }
    if (m.state === 'open') {
      g.fillStyle(INK, 1).fillRect(x - 36, y - 64, 6, 36);
      g.fillStyle(GREEN, 1).fillRect(x - 35, y - 63, 4, 34);
      return;
    }
    const colors = m.state === 'closed' ? [RED, 0xffffff] : [GREY, 0x5c5954];
    g.fillStyle(INK, 1).fillRect(x - 31, y - 28, 62, 9).fillRect(x - 31, y - 15, 62, 9);
    for (let i = 0; i < 6; i++) g.fillStyle(colors[i % 2]!, 1).fillRect(x - 30 + i * 10, y - 27, 10, 7).fillStyle(colors[(i + 1) % 2]!, 1).fillRect(x - 30 + i * 10, y - 14, 10, 7);
    this.fixed.push(this.tag('gate', m.lines, m.state === 'closed' ? RED : 0x14110f, '#ffffff', () => ({ x, y: y + 4 }), 'down'));
  }

  private drawCarrier(count: string | null): void {
    const g = this.carrier.clear();
    this.carrierOn = count !== null;
    if (count === null) return;
    const { x, y } = CARRIER;
    g.fillStyle(INK, 0.25).fillEllipse(x, y, 24, 7);
    g.fillStyle(INK, 1).fillRect(x - 8, y - 11, 7, 12).fillRect(x + 1, y - 11, 7, 12).fillRect(x - 10, y - 27, 20, 18).fillRect(x - 8, y - 40, 16, 15);
    g.fillStyle(0x2f4f8f, 1).fillRect(x - 7, y - 10, 5, 9).fillRect(x + 2, y - 10, 5, 9);
    g.fillStyle(0xf2c230, 1).fillRect(x - 9, y - 26, 18, 16);
    g.fillStyle(0xf0c090, 1).fillRect(x - 7, y - 36, 14, 10);
    g.fillStyle(0x2f4f8f, 1).fillRect(x - 7, y - 39, 14, 4).fillRect(x - 10, y - 36, 20, 2);
    g.fillStyle(INK, 1).fillRect(x - 4, y - 31, 2, 2).fillRect(x + 2, y - 31, 2, 2).fillRect(x + 5, y - 20, 14, 13);
    g.fillStyle(WOOD, 1).fillRect(x + 6, y - 19, 12, 11);
    g.fillStyle(PAPER, 1).fillRect(x + 8, y - 22, 8, 5);
    this.fixed.push(this.tag('carrier', [`${count} retido${count === '1' ? '' : 's'}`], PAPER, '#0a0908', () => ({ x: x + 30, y: y - 44 }), 'up'));
  }
}
