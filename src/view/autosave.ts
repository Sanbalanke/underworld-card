import type Phaser from 'phaser'
import type { MetaStore } from '../engine/meta.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { colorToCss } from './presentation.ts'

export const AUTOSAVE_LABEL = 'сохранено'
const SAVED_LABEL_MS = 1400

/** Shows a small "сохранено" text whenever this store writes the save slot. */
export function attachAutosaveIndicator(
  scene: Phaser.Scene,
  store: MetaStore,
): Phaser.GameObjects.Text {
  const text = scene.add
    .text(VIEW.W - L.margin, VIEW.H - L.margin, AUTOSAVE_LABEL, {
      fontFamily: L.family.sans,
      fontSize: L.font.tiny,
      color: colorToCss(L.color.success),
      shadow: TEXT_SHADOW,
    })
    .setOrigin(1, 1)
    .setAlpha(0)

  let hide: Phaser.Time.TimerEvent | null = null

  const unsubscribe = store.onSave(() => {
    hide?.remove(false)
    text.setAlpha(1)
    hide = scene.time.delayedCall(SAVED_LABEL_MS, () => text.setAlpha(0))
  })

  scene.events.once('shutdown', () => {
    unsubscribe()
    hide?.remove(false)
  })

  return text
}
