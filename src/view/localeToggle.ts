import Phaser from 'phaser'
import { getLocale, onLocale, setLocale } from '../i18n.ts'
import { L, VIEW } from './layout.ts'
import { colorToCss } from './presentation.ts'

const TOGGLE_SIZE = 44
/** Sits immediately left of the mute control (mute center is W - margin - 22). */
const TOGGLE_RIGHT = VIEW.W - L.margin - 22 - 52

/**
 * Visible RU/EN switch in the shared header. Selecting a locale persists it in
 * `i18n.ts`; the `onLocale` listener restarts the current scene so all labels
 * are rebuilt from the new dictionary. Backgrounds are preloaded/cached, so the
 * restart does not flash a black frame.
 */
export function addLocaleToggle(
  scene: Phaser.Scene,
  x = TOGGLE_RIGHT,
  y = 38,
): Phaser.GameObjects.Container {
  const container = scene.add.container(x, y).setDepth(200)
  const bg = scene.add.graphics()
  const label = scene.add
    .text(0, 0, getLocale().toUpperCase(), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.ink),
    })
    .setOrigin(0.5)

  let hovered = false

  const paint = (): void => {
    const tone = L.color.xp
    bg.clear()
    bg.fillStyle(tone, hovered ? L.button.hoverFillAlpha : L.button.fillAlpha)
    bg.fillRoundedRect(
      -TOGGLE_SIZE / 2,
      -TOGGLE_SIZE / 2,
      TOGGLE_SIZE,
      TOGGLE_SIZE,
      L.button.radius,
    )
    bg.lineStyle(L.button.strokeWidth, tone, 1)
    bg.strokeRoundedRect(
      -TOGGLE_SIZE / 2,
      -TOGGLE_SIZE / 2,
      TOGGLE_SIZE,
      TOGGLE_SIZE,
      L.button.radius,
    )
    label.setText(getLocale().toUpperCase())
  }

  const hit = scene.add
    .rectangle(0, 0, TOGGLE_SIZE, TOGGLE_SIZE, 0xffffff, 0.001)
    .setInteractive({ useHandCursor: true })

  hit
    .on('pointerover', () => {
      hovered = true
      paint()
    })
    .on('pointerout', () => {
      hovered = false
      paint()
    })
    .on('pointerdown', () => {
      setLocale(getLocale() === 'ru' ? 'en' : 'ru')
    })

  container.add([bg, label, hit])
  paint()

  const unsubscribe = onLocale(() => scene.scene.restart())
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe)

  return container
}
