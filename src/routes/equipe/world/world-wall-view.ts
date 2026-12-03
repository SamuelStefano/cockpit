import type Phaser from 'phaser';
import type { TeamWallItem } from '../../../../shared/team-wall';
import { WALL_COLORS, WALL_ICONS, hitWall, wallBadge, wallFrame, wallName, wallSlots, wallTiles, type WallRect, type WallTile } from './world-wall';

const OUTLINE = 0x0a0908;
const SCROLL_WIDTHS = [11, 7, 9, 5];

export class WallView {
  private readonly slots: WallRect[];
  private readonly g: Phaser.GameObjects.Graphics;
  private texts: Phaser.GameObjects.Text[] = [];
  private tiles: WallTile[];
  private drawn = '';

  constructor(private readonly scene: Phaser.Scene, readonly bays: readonly WallRect[], private readonly depth: number, private readonly font: string) {
    this.slots = wallSlots(bays);
    this.tiles = wallTiles(this.slots, []);
    this.g = scene.add.graphics().setDepth(depth);
  }

  setItems(items: readonly TeamWallItem[]): void {
    this.tiles = wallTiles(this.slots, items);
    for (const t of this.texts) t.destroy();
    this.texts = [];
    for (const t of this.tiles) {
      if (t.kind === 'more') this.label(t.x + t.w / 2, t.y + t.h / 2, `+${t.count}`, '#ffffff');
      if (t.kind !== 'agent') continue;
      this.label(t.x + t.w / 2, t.y + 17, wallName(t.item.nome), WALL_COLORS[t.item.status].ink);
      const badge = wallBadge(t.item.paralelas);
      if (badge) this.label(t.x + t.w - 7, t.y + 6, badge, '#ffd166', '#0a0908');
    }
    this.drawn = '';
  }

  hit(x: number, y: number): string | null {
    return hitWall(this.tiles, x, y);
  }

  tick(now: number): void {
    const f = wallFrame(now);
    const key = `${f.scroll}:${f.blink}`;
    if (key === this.drawn) return;
    this.drawn = key;
    this.g.clear();
    for (const t of this.tiles) this.draw(t, f);
  }

  private label(x: number, y: number, text: string, color: string, background?: string): void {
    const t = this.scene.add.text(Math.round(x), Math.round(y), text, { fontFamily: `${this.font}, monospace`, fontSize: '8px', color, ...(background ? { backgroundColor: background } : {}) });
    t.setOrigin(0.5, 0.5).setPosition(Math.round(x - t.width / 2) + t.width / 2, Math.round(y - t.height / 2) + t.height / 2).setDepth(this.depth + 0.1);
    this.texts.push(t);
  }

  private fill(color: number, x: number, y: number, w: number, h: number): void {
    this.g.fillStyle(color, 1).fillRect(x, y, w, h);
  }

  private draw(t: WallTile, f: { scroll: number; blink: boolean }): void {
    const status = t.kind === 'agent' ? t.item.status : 'offline';
    const c = WALL_COLORS[status];
    const lit = status !== 'waiting' || f.blink;
    this.fill(OUTLINE, t.x, t.y, t.w, t.h);
    this.fill(lit ? c.edge : c.screen, t.x + 1, t.y + 1, t.w - 2, t.h - 2);
    this.fill(c.screen, t.x + 2, t.y + 2, t.w - 4, t.h - 4);
    if (t.kind !== 'agent') return;
    const ink = status === 'offline' ? 0x6b7192 : status === 'waiting' && f.blink ? 0xf0a830 : 0xffffff;
    WALL_ICONS[t.item.ultimoPasso].forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] === '#') this.fill(ink, t.x + 4 + i, t.y + 4 + j, 1, 1);
    });
    if (status !== 'working') return;
    for (let line = 0; line < 3; line++) this.fill(0xa8f0b8, t.x + 13, t.y + 4 + line * 3, SCROLL_WIDTHS[(line + f.scroll) % SCROLL_WIDTHS.length]!, 1);
    if (f.blink) this.fill(0xffffff, t.x + 24, t.y + 10, 2, 2);
  }
}
