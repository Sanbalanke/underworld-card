import type Phaser from 'phaser'
import { addAudioToggle } from './audioToggle.ts'
import { addLocaleToggle } from './localeToggle.ts'
import { addOnboardingHelpButton } from './onboardingHelp.ts'
import { L } from './layout.ts'
import { MAIN_NAV, type SceneKey } from './routing.ts'
import { startScene } from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

export const NAV_START_X = L.margin + 200
const NAV_STEP = 160
const NAV_WIDTH = 140
const NAV_HEIGHT = 40
/**
 * Raised only on screens whose scrolling content can creep under the header.
 * Full-screen overlays there are built later, so this stays a per-scene opt-in
 * rather than lifting the tabs above modal scrims everywhere.
 */
export const NAV_RAISED_DEPTH = 60

/** Shared right-side header controls: «?» help, RU/EN locale and mute. */
export function addHeaderControls(scene: Phaser.Scene): void {
  addAudioToggle(scene)
  addLocaleToggle(scene)
  addOnboardingHelpButton(scene)
}

/**
 * Shared top tabs in one fixed order on every scene. `startX` is the left edge
 * of the first pill, so a scene title can reserve space before it. The current
 * scene is shown as an active outline pill; debug scenes (combat, dungeon) are
 * not part of the tab list. Help, locale and mute controls live in the same header.
 */
export function addSceneNav(
  scene: Phaser.Scene,
  current: SceneKey,
  y = 38,
  startX = NAV_START_X,
  depth = 0,
): void {
  addHeaderControls(scene)

  MAIN_NAV.forEach((item, index) => {
    const active = item.scene === current
    const button = addOutlineButton(scene, {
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
      hoverSound: true,
      onClick: () => startScene(scene, item.scene),
    })
    button.container.setDepth(depth)
  })
}
