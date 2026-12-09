import Phaser from 'phaser'
import { L, VIEW } from './layout.ts'

export type SceneBackgroundName =
  | 'menu'
  | 'shop'
  | 'collection'
  | 'squad'
  | 'dungeon1'
  | 'dungeon2'
  | 'dungeon3'
  | 'tournament'

const keyFor = (name: SceneBackgroundName): string => `scene-bg-${name}`

const urlFor = (name: SceneBackgroundName): string =>
  `${import.meta.env.BASE_URL}bg/${name}.png`

const BACKGROUND_KEY_PREFIX = 'scene-bg-'

const BACKDROP_ID = 'bg-backdrop'

/** Matches the in-canvas fallback: deep plum at the top into the page base. */
const BACKDROP_FALLBACK =
  'linear-gradient(180deg, #1e1833 0%, #0d0a14 100%)'

/**
 * Keep the fixed DOM layer behind the canvas on the same scene background as
 * the canvas itself. Scale.FIT letterboxes the 16:9 canvas inside other window
 * shapes; painting the same image on this layer makes those bands show the
 * continuation of the scene instead of the black page background.
 *
 * The gradient stays as a second background layer so a missing file degrades
 * to the same plum fallback as `drawFallbackGradient()` rather than to black.
 */
function syncPageBackdrop(
  name: SceneBackgroundName | null,
  hasTexture: boolean,
): void {
  const element = document.getElementById(BACKDROP_ID)
  if (element === null) return

  element.style.backgroundImage =
    name !== null && hasTexture
      ? `url("${urlFor(name)}"), ${BACKDROP_FALLBACK}`
      : BACKDROP_FALLBACK
  element.dataset.scene = name ?? 'fallback'
}

type PatchedProcessError = (() => void) & { __sceneBackgroundPatched?: boolean }

/**
 * `load.image` reports a missing file through `File.onProcessError`, which also
 * writes a console error. Missing optional backgrounds are expected and handled
 * by the gradient fallback, so mute only that log line for our keys while
 * leaving Phaser's loader error bookkeeping untouched.
 */
function muteOptionalBackgroundErrors(): void {
  const proto = Phaser.Loader.File.prototype as unknown as {
    onProcessError: PatchedProcessError
  }
  const original = proto.onProcessError
  if (original.__sceneBackgroundPatched) return

  const patched: PatchedProcessError = function (this: Phaser.Loader.File) {
    if (this.key.startsWith(BACKGROUND_KEY_PREFIX)) {
      const error = console.error
      console.error = () => undefined
      try {
        original.call(this)
      } finally {
        console.error = error
      }
      return
    }

    original.call(this)
  }

  patched.__sceneBackgroundPatched = true
  proto.onProcessError = patched
}

muteOptionalBackgroundErrors()

/**
 * Queue an optional scene background in `preload()`. Phaser keeps textures in
 * the global TextureManager, so the same file is only downloaded once; if a
 * file is missing the failed key is retried on the next scene entry and the
 * scene simply renders the gradient fallback.
 */
export function preloadSceneBackground(
  scene: Phaser.Scene,
  name: SceneBackgroundName | null,
): void {
  if (name === null) return

  const key = keyFor(name)
  if (scene.textures.exists(key)) return

  scene.load.image(key, urlFor(name))
}

/**
 * Draw the full-canvas background stack for a scene. The gradient is always
 * present as a fallback; when the preloaded texture exists it is drawn as a
 * direct scene child using cover scaling, then the readability scrim and
 * vignette are layered on top. Called from `create()` every time the scene is
 * (re)entered, so the image GameObject is never cached between runs.
 */
export function addSceneBackground(
  scene: Phaser.Scene,
  name: SceneBackgroundName | null,
): void {
  const key = name !== null ? keyFor(name) : null
  const hasTexture = key !== null && scene.textures.exists(key)

  syncPageBackdrop(name, hasTexture)
  drawFallbackGradient(scene)

  if (key !== null && hasTexture) {
    addCoverImage(scene, key)
  }

  scene.add
    .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, L.background.scrimAlpha)
    .setDepth(-99)

  drawVignette(scene)
}

function drawFallbackGradient(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-101)
  g.fillGradientStyle(0x1e1833, 0x1e1833, L.color.bg, L.color.bg, 1)
  g.fillRect(0, 0, VIEW.W, VIEW.H)
}

function drawVignette(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-99)
  for (let i = 0; i < 10; i += 1) {
    const inset = i * 26
    const alpha = 0.09 - i * 0.008
    if (alpha <= 0) break
    g.lineStyle(56, 0x000000, alpha)
    g.strokeRect(inset, inset, VIEW.W - inset * 2, VIEW.H - inset * 2)
  }
}

function addCoverImage(scene: Phaser.Scene, key: string): void {
  const texture = scene.textures.get(key)
  const imageWidth = texture.source[0]?.width || VIEW.W
  const imageHeight = texture.source[0]?.height || VIEW.H
  // COVER: fill 1920x1080 edge-to-edge and crop the excess. Never use
  // fit/contain here, otherwise non-16:9 sources leave letterbox bars.
  const scale = Math.max(VIEW.W / imageWidth, VIEW.H / imageHeight)

  scene.add
    .image(VIEW.W / 2, VIEW.H / 2, key)
    .setOrigin(0.5)
    .setScale(scale)
    .setDepth(-100)
}
