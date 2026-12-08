import type Phaser from 'phaser'
import { L } from './layout.ts'
import { MAIN_NAV, type SceneKey } from './routing.ts'
import { addOutlineButton } from './uiButton.ts'

const NAV_START_X = L.margin + 200
const NAV_STEP = 160
const NAV_WIDTH = 140
const NAV_HEIGHT = 40

/**
 * Shared top tabs in one fixed order on every scene. `startX` is the left edge
 * of the first pill, so a scene title can reserve space before it. The current
 * scene is shown as an active outline pill; debug scenes (combat, dungeon) are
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
    addOutlineButton(scene, {
      x: startX + NAV_WIDTH / 2 + index * NAV_STEP,
      y,
      width: NAV_WIDTH,
      height: NAV_HEIGHT,
      radius: NAV_HEIGHT / 2,
      label: item.label,
      active,
      primary: active,
      enabled: !active,
      fontSize: L.font.body,
      onClick: () => scene.scene.start(item.scene),
    })
  })
}
