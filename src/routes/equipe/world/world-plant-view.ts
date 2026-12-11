import type Phaser from 'phaser';
import { POWER_LABEL, type BoxPowerState } from '../../../components/power/box-power-view';
import { PLANT, plantLook } from './world-plant';

const INK = 0x0a0908;
const WALL = 0x7d8794;
const ROOF = 0x4a525e;
const BRICK = 0xa8553a;
const GLASS_ON = 0xffe27a;
const GLASS_OFF = 0x232830;

export class PlantView {
  private readonly body: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private drawn: BoxPowerState | null = null;

  constructor(scene: Phaser.Scene, font: string, depth: number, labelDepth: number) {
    this.body = scene.add.graphics().setDepth(depth);
    this.label = scene.add.text(PLANT.x, PLANT.y + 4, '', { fontFamily: `${font}, monospace`, fontSize: '16px', color: '#ffffff', backgroundColor: '#14110f', padding: { x: 6, y: 2 } })
      .setOrigin(0.5, 0).setDepth(labelDepth).setVisible(false);
  }

  set(state: BoxPowerState | null): void {
    if (state === this.drawn) return;
    this.drawn = state;
    const g = this.body.clear();
    this.label.setVisible(state !== null);
    if (state === null) return;
    const { x, y } = PLANT;
    const look = plantLook(state);
    g.fillStyle(INK, 0.25).fillEllipse(x, y, 72, 12);
    g.fillStyle(INK, 1).fillRect(x + 8, y - 74, 18, 40).fillRect(x - 32, y - 42, 64, 43);
    g.fillStyle(BRICK, 1).fillRect(x + 10, y - 72, 14, 36);
    g.fillStyle(WALL, 1).fillRect(x - 30, y - 34, 60, 33);
    g.fillStyle(ROOF, 1).fillRect(x - 30, y - 40, 60, 7);
    for (const wx of [x - 25, x + 13]) g.fillStyle(INK, 1).fillRect(wx - 1, y - 27, 14, 14).fillStyle(look.lit ? GLASS_ON : GLASS_OFF, 1).fillRect(wx, y - 26, 12, 12);
    g.fillStyle(INK, 1).fillRect(x - 8, y - 22, 16, 22);
    g.fillStyle(look.lamp, 1).fillCircle(x, y - 29, 4);
    if (look.smoke) g.fillStyle(0xe8e6e0, 0.85).fillCircle(x + 17, y - 80, 6).fillCircle(x + 24, y - 89, 8);
    this.label.setText(`Usina: ${POWER_LABEL[state]}`);
  }
}
