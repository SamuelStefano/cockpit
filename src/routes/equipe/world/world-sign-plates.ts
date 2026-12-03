import type Phaser from 'phaser';
import type { ReadSign } from './world-signs';

const ARROW: Record<string, string> = { Norte: '↑', Sul: '↓', Leste: '→', Oeste: '←' };
const MIN_ZOOM = 0.75;
const POST_TOP = 52;
const PAD_X = 7;
const PAD_Y = 4;

export interface PlateText { title: string; ways: string[] }

export function plateText(sign: ReadSign): PlateText {
  const ways = sign.lines.flatMap((line) => {
    const m = /^(Norte|Sul|Leste|Oeste): (.+)$/.exec(line);
    return m ? [`${ARROW[m[1]!]} ${m[2]}`] : [];
  });
  return { title: sign.title.split(' × ').join('\n× ').toUpperCase(), ways };
}

export const platesVisible = (zoom: number): boolean => zoom >= MIN_ZOOM;

function makePlate(scene: Phaser.Scene, sign: ReadSign, font: string, depth: number): Phaser.GameObjects.Container {
  const { title, ways } = plateText(sign);
  const style = { fontFamily: `${font}, monospace`, fontSize: '16px', align: 'center' };
  const head = scene.add.text(0, 0, title, { ...style, color: '#ffffff' }).setOrigin(0.5, 0);
  const body = ways.length ? scene.add.text(0, 0, ways.join('\n'), { ...style, color: '#ffe08a' }).setOrigin(0.5, 0) : null;
  const w = Math.ceil(Math.max(head.width, body?.width ?? 0)) + PAD_X * 2;
  const h = Math.ceil(head.height + (body ? body.height + 2 : 0)) + PAD_Y * 2;
  const g = scene.add.graphics();
  g.fillStyle(0x1f4d36, 0.97).fillRect(-w / 2, -h, w, h);
  g.lineStyle(2, 0xf4ecd8, 1).strokeRect(-w / 2 + 1, -h + 1, w - 2, h - 2);
  head.setPosition(0, -h + PAD_Y);
  body?.setPosition(0, -h + PAD_Y + head.height + 2);
  return scene.add.container(sign.x, sign.y - POST_TOP, body ? [g, head, body] : [g, head]).setDepth(depth);
}

export class SignPlates {
  private readonly plates: { sign: ReadSign; c: Phaser.GameObjects.Container }[];

  constructor(scene: Phaser.Scene, signs: readonly ReadSign[], font: string, depth: number) {
    this.plates = signs.map((sign) => ({ sign, c: makePlate(scene, sign, font, depth) }));
  }

  draw(zoom: number, scale: number, reading: ReadSign | null): void {
    const on = platesVisible(zoom);
    for (const p of this.plates) p.c.setVisible(on && p.sign !== reading).setScale(scale);
  }
}
