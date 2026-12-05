import Phaser from 'phaser'
import { L } from './layout.ts'
import { colorToCss } from './presentation.ts'
import { MAIN_NAV, type SceneKey } from './routing.ts'

const NAV_START_X = L.margin + 200
const NAV_STEP = 160

/**
 * Draws the shared top tabs in one fixed order on every scene. The current
 * scene is shown in gold and not clickable; debug scenes (combat, dungeon) are
 * not part of the tab list.
 */
export function addSceneNav(
  scene: Phaser.Scene,
  current: SceneKey,
  y = 38,
  startX = NAV_START_X,
): void {
  MAIN_NAV.forEach((item, index) => {
    const active = item.scene === current
    const text = scene.add.text(startX + index * NAV_STEP, y, `→ ${item.label}`, {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(active ? L.color.gold : L.color.xp),
    })

    if (active) return

    text
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => scene.scene.start(item.scene))
  })
}
