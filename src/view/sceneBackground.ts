import Phaser from 'phaser'
import { assetUrl } from '../assetUrl.ts'

export type SceneBackgroundName =
  | 'menu'
  | 'shop'
  | 'collection'
  | 'squad'
  | 'dungeon1'
  | 'dungeon2'
  | 'dungeon3'
  | 'tournament'
  | 'event-chest'
  | 'event-trap'

/** Event overlays reuse the same optional-asset pipeline as scene backgrounds. */
export type EventBackgroundName = 'event-chest' | 'event-trap'

const keyFor = (name: SceneBackgroundName): string => `scene-bg-${name}`

const urlFor = (name: SceneBackgroundName): string =>
  assetUrl(`bg/${name}.png`)

const BACKGROUND_KEY_PREFIX = 'scene-bg-'

const BACKDROP_ID = 'bg-backdrop'

/** Page fallback under the optional scene image. */
const BACKDROP_FALLBACK =
  'linear-gradient(180deg, #1e1833 0%, #0d0a14 100%)'

/** Each dungeon keeps its own palette when the matching PNG is absent. */
const DUNGEON_GRADIENTS = {
  dungeon1: { top: 0x332014, bottom: 0x120b09 },
  dungeon2: { top: 0x10303b, bottom: 0x071216 },
  dungeon3: { top: 0x2a1238, bottom: 0x0d0714 },
} as const

const DUNGEON_BACKDROP_FALLBACKS: Partial<Record<SceneBackgroundName, string>> = {
  dungeon1: 'linear-gradient(180deg, #332014 0%, #120b09 100%)',
  dungeon2: 'linear-gradient(180deg, #10303b 0%, #071216 100%)',
  dungeon3: 'linear-gradient(180deg, #2a1238 0%, #0d0714 100%)',
}

function backdropFallback(name: SceneBackgroundName | null): string {
  return (name !== null ? DUNGEON_BACKDROP_FALLBACKS[name] : undefined) ?? BACKDROP_FALLBACK
}

function dungeonPalette(
  fallback: SceneBackgroundName,
): { top: number; bottom: number } {
  if (fallback === 'dungeon2' || fallback === 'dungeon3') {
    return DUNGEON_GRADIENTS[fallback]
  }
  return DUNGEON_GRADIENTS.dungeon1
}

/**
 * Map the saved run's dungeon id to its optional background asset. The node-map
 * scene and the retired linear scene share the same three dungeon images.
 */
export function dungeonBackgroundName(
  dungeonId: string | null | undefined,
): SceneBackgroundName {
  if (dungeonId === 'sunken-temple') return 'dungeon2'
  if (dungeonId === 'abyss-throne') return 'dungeon3'
  return 'dungeon1'
}

/**
 * Point the fixed DOM layer behind the transparent canvas at the active scene
 * background. This layer is the single visual background source: CSS `cover`
 * handles any window shape, including the bands Scale.FIT leaves around the
 * 1920x1080 game frame.
 *
 * The gradient stays as a second background layer so a missing file degrades
 * to a plum fallback rather than to black.
 */
function syncPageBackdrop(
  name: SceneBackgroundName | null,
  hasTexture: boolean,
): void {
  const element = document.getElementById(BACKDROP_ID)
  if (element === null) return

  const fallback = backdropFallback(name)
  element.style.backgroundImage =
    name !== null && hasTexture ? `url("${urlFor(name)}"), ${fallback}` : fallback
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
 * Queue an optional scene background in `preload()`. It is only an existence
 * probe now: the canvas is transparent and never draws the texture. Keeping the
 * probe means the CSS backdrop never requests a missing file; a missing file
 * silently falls back to the gradient and is retried on the next scene entry.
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
 * Point the DOM backdrop at the scene background. The canvas itself is
 * transparent, so there is exactly one rendered background layer. CSS `cover`
 * fills the whole window and its letterbox bands without any scale math.
 */
export function addSceneBackground(
  scene: Phaser.Scene,
  name: SceneBackgroundName | null,
): void {
  const key = name !== null ? keyFor(name) : null
  const hasTexture = key !== null && scene.textures.exists(key)

  syncPageBackdrop(name, hasTexture)
}

const EVENT_SCRIM_ALPHA = 0.42

/**
 * Draws a background texture with the BG-01 cover math (scale to fill, then
 * crop the overflow) inside an arbitrary rectangle. Without a texture it draws
 * the dungeon gradient bands instead, so a missing optional asset never leaves
 * a black hole. The caller decides whether to add a readability scrim.
 */
function addCover(
  scene: Phaser.Scene,
  key: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fallback: SceneBackgroundName,
  scrimAlpha: number,
): Phaser.GameObjects.Container {
  const layer = scene.add.container(0, 0)
  const source = scene.textures.exists(key)
    ? (scene.textures.get(key).getSourceImage() as
        | HTMLImageElement
        | HTMLCanvasElement)
    : null

  if (source !== null && source.width > 0 && source.height > 0) {
    // Cover inside the frame: scale to fill, then crop the overflow. Keeping
    // the crop centered lets the image stay centered on the frame with origin
    // 0.5 while `setCrop` discards everything outside the bounds.
    const scale = Math.max(width / source.width, height / source.height)
    const cropWidth = width / scale
    const cropHeight = height / scale
    layer.add(
      scene.add
        .image(x, y, key)
        .setOrigin(0.5)
        .setScale(scale)
        .setCrop(
          (source.width - cropWidth) / 2,
          (source.height - cropHeight) / 2,
          cropWidth,
          cropHeight,
        ),
    )
  } else {
    // Gradient fallback: draw bands inside the frame only.
    const palette = dungeonPalette(fallback)
    const top = Phaser.Display.Color.IntegerToColor(palette.top)
    const bottom = Phaser.Display.Color.IntegerToColor(palette.bottom)
    const graphics = scene.add.graphics()
    const bands = 32
    const bandHeight = height / bands
    const left = x - width / 2
    const topY = y - height / 2

    for (let index = 0; index < bands; index += 1) {
      const mix = index / (bands - 1)
      const color = Phaser.Display.Color.GetColor(
        Math.round(top.red + (bottom.red - top.red) * mix),
        Math.round(top.green + (bottom.green - top.green) * mix),
        Math.round(top.blue + (bottom.blue - top.blue) * mix),
      )
      graphics.fillStyle(color, 1)
      graphics.fillRect(left, topY + index * bandHeight, width, bandHeight + 1)
    }

    layer.add(graphics)
  }

  if (scrimAlpha > 0) {
    layer.add(scene.add.rectangle(x, y, width, height, 0x05030a, scrimAlpha))
  }
  return layer
}

/**
 * Draw the event art as the background of an event panel, clipped to the
 * panel rectangle. Unlike the old full-screen modal background this keeps the
 * dungeon scene visible outside the frame. The image is cropped with the same
 * cover math as BG-01, while `setCrop` clips it to the panel bounds in both
 * renderers. A soft scrim keeps labels readable; the object is recreated on
 * every call so repeated overlays never reuse a stale background.
 */
export function addEventPanelBackground(
  scene: Phaser.Scene,
  name: EventBackgroundName,
  x: number,
  y: number,
  width: number,
  height: number,
  fallback: SceneBackgroundName = 'dungeon1',
): Phaser.GameObjects.Container {
  return addCover(
    scene,
    keyFor(name),
    x,
    y,
    width,
    height,
    fallback,
    EVENT_SCRIM_ALPHA,
  )
}

/**
 * Full-canvas dungeon cover used by the DUN-06 duel picker. It hides the map
 * UI behind the overlay without dimming the art, so the selection screen keeps
 * the same BG-01 background as the rest of the run. No scrim is added.
 */
export function addSceneBackgroundCover(
  scene: Phaser.Scene,
  name: SceneBackgroundName,
  x: number,
  y: number,
  width: number,
  height: number,
): Phaser.GameObjects.Container {
  return addCover(scene, keyFor(name), x, y, width, height, name, 0)
}
