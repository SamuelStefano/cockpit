import type Phaser from 'phaser';
import type { Pt, V2Map } from './world-v2-check';
import type { V2Layout } from './world-v2-layout';
import type { Prompt } from './world-player-cars';
import { VillageActions, type Computers, type Offer } from './world-actions';
import { readSigns, type ReadSign } from './world-signs';
import { playerSeats, standSpot } from './world-sit';

const TAP_MS = 350;
const PAD = 10;

const LABEL: Record<Offer['kind'], string> = { sign: 'E · Ler placa', seat: 'E · Sentar', pc: 'E · Usar o computador' };

function anchor(o: Offer): Pt {
  if (o.kind === 'seat') return { x: o.seat.x, y: o.seat.y - 58 };
  if (o.kind === 'pc') return { x: o.pc.x + o.pc.w / 2, y: o.pc.y - 6 };
  return { x: o.sign.x, y: o.sign.y - 52 };
}

export interface ActionsHost {
  scene: Phaser.Scene;
  map: V2Map;
  layout: V2Layout;
  avatar: Phaser.GameObjects.Sprite;
  prompt: Prompt;
  font: string;
  depth: number;
  taken: () => Pt[];
  free: (p: Pt) => boolean;
  computers?: Computers;
}

export class VillageActionsView extends VillageActions {
  private box: Phaser.GameObjects.Container | null = null;
  private shown: ReadSign | null = null;

  constructor(private readonly host: ActionsHost) {
    super(host.map, readSigns(host.map), playerSeats(host.layout), host.avatar, host.taken, (back) => standSpot(host.map, host.layout.reach, back, host.free), host.computers);
  }

  private onPrompt(p: Pt): boolean {
    const { c, w, h } = this.host.prompt;
    return c.visible && Math.abs(p.x - c.x) <= (w * c.scaleX) / 2 && p.y <= c.y + 4 && p.y >= c.y - h * c.scaleY - 4;
  }

  private onBox(p: Pt): boolean {
    return this.box?.getBounds().contains(p.x, p.y) ?? false;
  }

  pointer(p: Pt, heldMs: number): boolean {
    return heldMs <= TAP_MS && this.tap(p, this.onPrompt(p) || this.onBox(p));
  }

  draw(visible: boolean, scale: number): void {
    this.step();
    this.drawBox(visible, scale);
    const { prompt, avatar } = this.host;
    const offer = this.offer();
    const at = this.seat ? { x: avatar.x, y: avatar.y - 72 } : offer ? anchor(offer) : null;
    prompt.c.setVisible(visible && !!at);
    if (!at) return;
    prompt.say(this.seat || !offer ? 'E · Levantar' : LABEL[offer.kind]);
    prompt.c.setPosition(Math.round(at.x), Math.round(at.y));
  }

  private drawBox(visible: boolean, scale: number): void {
    if (this.shown !== this.reading) {
      this.box?.destroy();
      this.box = this.reading ? this.makeBox(this.reading) : null;
      this.shown = this.reading;
    }
    this.box?.setVisible(visible).setScale(scale);
  }

  private makeBox(sign: ReadSign): Phaser.GameObjects.Container {
    const { scene, font, depth } = this.host;
    const style = { fontFamily: `${font}, monospace`, fontSize: '16px', align: 'center', wordWrap: { width: 260 } };
    const title = scene.add.text(0, 0, sign.title, { ...style, color: '#3fd17f' }).setOrigin(0.5, 0);
    const body = scene.add.text(0, 0, sign.lines.join('\n'), { ...style, color: '#ffffff', lineSpacing: 2 }).setOrigin(0.5, 0);
    const w = Math.ceil(Math.max(title.width, body.width)) + PAD * 2;
    const h = Math.ceil(title.height + body.height) + PAD * 2 + 4;
    const g = scene.add.graphics();
    g.fillStyle(0x14110f, 0.95).fillRoundedRect(-w / 2, -h, w, h, 8);
    g.lineStyle(1, 0x39342e, 1).strokeRoundedRect(-w / 2 + 0.5, -h + 0.5, w - 1, h - 1, 8);
    title.setPosition(0, -h + PAD);
    body.setPosition(0, -h + PAD + title.height + 4);
    const box = scene.add.container(Math.round(sign.x), Math.round(sign.y - 50), [g, title, body]).setDepth(depth);
    return box.setSize(w, h);
  }
}
