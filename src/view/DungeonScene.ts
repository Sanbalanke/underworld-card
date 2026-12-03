import Phaser from 'phaser'
import { L, VIEW } from './layout.ts'
import { colorToCss } from './presentation.ts'

/** Placeholder for T-12: the dungeon run itself is not part of the squad ticket. */
export class DungeonScene extends Phaser.Scene {
  constructor() {
    super('dungeon')
  }

  create(): void {
    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 90, 'Подземелье', {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(L.color.ink),
      })
      .setOrigin(0.5)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 10, 'Скоро', {
        fontFamily: L.family.serif,
        fontSize: '56px',
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 + 70, 'Забег появится в T-12. Проверьте отряд и знамя.', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)

    this.nav(L.margin, L.margin, '→ Отряд', 'squad')
    this.nav(L.margin + 160, L.margin, '→ Коллекция', 'collection')
    this.nav(L.margin + 350, L.margin, '→ Бой', 'combat')
  }

  private nav(x: number, y: number, label: string, scene: string): void {
    this.add
      .text(x, y, label, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scene.start(scene))
  }
}
