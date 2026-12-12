import Phaser from 'phaser'
import { L } from './layout.ts'

type AlphaObject = Phaser.GameObjects.GameObject & {
  alpha: number
  setAlpha: (value: number) => unknown
}

const transitioning = new WeakSet<Phaser.Scene>()
let pendingFadeIn = false

function fadeOutThen(scene: Phaser.Scene, action: () => void): void {
  if (transitioning.has(scene)) return
  transitioning.add(scene)
  pendingFadeIn = true

  const camera = scene.cameras.main
  camera.fadeOut(L.motion.sceneFadeMs, 13, 10, 20)
  camera.once('camerafadeoutcomplete', action)
}

/** Soft scene change used by navigation and result actions. */
export function startScene(scene: Phaser.Scene, key: string): void {
  fadeOutThen(scene, () => scene.scene.start(key))
}

/** Soft restart used after decisions that rebuild the current scene. */
export function restartScene(scene: Phaser.Scene): void {
  fadeOutThen(scene, () => scene.scene.restart())
}

/** Fade the new scene in only when it was entered through a transition. */
export function beginScene(scene: Phaser.Scene): void {
  transitioning.delete(scene)
  if (!pendingFadeIn) return

  pendingFadeIn = false
  scene.cameras.main.fadeIn(L.motion.sceneFadeMs, 13, 10, 20)
}

/** Fade a prepared overlay container as one unit. */
export function revealLayer(
  scene: Phaser.Scene,
  layer: Phaser.GameObjects.Container,
): void {
  layer.setAlpha(0)
  scene.tweens.add({
    targets: layer,
    alpha: 1,
    duration: L.motion.overlayFadeMs,
    ease: 'Sine.easeOut',
  })
}

/** Snapshot the display-list length before building a direct overlay. */
export function markOverlay(scene: Phaser.Scene): number {
  return scene.children.list.length
}

/** Reveal every direct scene child created after `markOverlay`. */
export function revealNewChildren(scene: Phaser.Scene, mark: number): void {
  const objects = scene.children.list
    .slice(mark)
    .filter((child): child is AlphaObject => {
      const candidate = child as Partial<AlphaObject>
      return typeof candidate.setAlpha === 'function'
    })

  if (objects.length === 0) return

  for (const object of objects) object.setAlpha(0)
  scene.tweens.add({
    targets: objects,
    alpha: 1,
    duration: L.motion.overlayFadeMs,
    ease: 'Sine.easeOut',
  })
}
