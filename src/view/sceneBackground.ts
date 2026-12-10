import Phaser from 'phaser'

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

/** Page fallback under the optional scene image. */
const BACKDROP_FALLBACK =
  'linear-gradient(180deg, #1e1833 0%, #0d0a14 100%)'

/** Each dungeon keeps its own palette when the matching PNG is absent. */
const DUNGEON_BACKDROP_FALLBACKS: Partial<Record<SceneBackgroundName, string>> = {
  dungeon1: 'linear-gradient(180deg, #332014 0%, #120b09 100%)',
  dungeon2: 'linear-gradient(180deg, #10303b 0%, #071216 100%)',
  dungeon3: 'linear-gradient(180deg, #2a1238 0%, #0d0714 100%)',
}

function backdropFallback(name: SceneBackgroundName | null): string {
  return (name !== null ? DUNGEON_BACKDROP_FALLBACKS[name] : undefined) ?? BACKDROP_FALLBACK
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
