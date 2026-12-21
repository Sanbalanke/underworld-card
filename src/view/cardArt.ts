import Phaser from 'phaser'
import { assetUrl } from '../assetUrl.ts'
import { loadCards } from '../engine/cards.ts'
import { baseCardId } from '../engine/squad.ts'

/** Phaser texture key prefix for optional card illustrations. */
export const CARD_ART_KEY_PREFIX = 'card-art-'

const LEVEL_MIN = 1
const LEVEL_MAX = 3
/** Derived texture that already contains the centre-cropped card art. */
const CARD_FIT_SUFFIX = '-fit'

/** Levels use 1-based assets; clamp so a malformed VM still gets a safe path. */
export function cardArtLevel(level: number): number {
  if (!Number.isFinite(level)) return LEVEL_MIN
  return Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, Math.trunc(level)))
}

/** Texture key shared by the preloader and `CardView`. */
export function cardArtKey(id: string, level: number): string {
  return `${CARD_ART_KEY_PREFIX}${baseCardId(id)}-${cardArtLevel(level)}`
}

/** Canonical public path: `art/<id>-<1|2|3>.png`. */
export function cardArtPath(id: string, level: number): string {
  return `art/${baseCardId(id)}-${cardArtLevel(level)}.png`
}

function cardArtUrl(id: string, level: number): string {
  return assetUrl(cardArtPath(id, level))
}

/**
 * Queue every card illustration once per session. Files are optional: a missing
 * PNG simply leaves `textures.exists` false and `CardView` keeps its emblem.
 * The first scene that calls this pays the load cost; later scenes reuse the
 * global Phaser texture cache.
 */
let preloadQueued = false

export function preloadCardArt(scene: Phaser.Scene): void {
  if (preloadQueued) return
  preloadQueued = true

  for (const card of loadCards()) {
    card.levels.forEach((_level, index) => {
      const key = cardArtKey(card.id, index + 1)
      if (scene.textures.exists(key)) return
      scene.load.image(key, cardArtUrl(card.id, index + 1))
    })
  }
}

type PatchedProcessError = (() => void) & { __cardArtPatched?: boolean }

/**
 * Missing optional art is expected. Mirror BG-01: silence only Phaser's own
 * `console.error` for our texture keys, and leave the loader bookkeeping intact
 * so `textures.exists` still reports the fallback state.
 */
function muteOptionalCardArtErrors(): void {
  const proto = Phaser.Loader.File.prototype as unknown as {
    onProcessError: PatchedProcessError
  }
  const original = proto.onProcessError
  if (original.__cardArtPatched) return

  const patched: PatchedProcessError = function (this: Phaser.Loader.File) {
    if (this.key.startsWith(CARD_ART_KEY_PREFIX)) {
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

  patched.__cardArtPatched = true
  proto.onProcessError = patched
}

muteOptionalCardArtErrors()

/**
 * Build (or reuse) a centre-cropped texture for the fixed portrait art slot.
 * `cover` scaling keeps the illustration focus centred and lets the bottom stat
 * row overlap the lower edge without stretching the 4:3 source.
 */
export function cardArtFitTexture(
  scene: Phaser.Scene,
  id: string,
  level: number,
  width: number,
  height: number,
): string | null {
  const key = cardArtKey(id, level)
  if (!scene.textures.exists(key)) return null

  const fitKey = `${key}${CARD_FIT_SUFFIX}`
  if (scene.textures.exists(fitKey)) return fitKey

  const source = scene.textures.get(key).getSourceImage() as
    | HTMLImageElement
    | HTMLCanvasElement
  if (!source.width || !source.height) return null

  // Cover: fill the slot without stretching, keeping the focus in the centre.
  const scale = Math.max(width / source.width, height / source.height)
  const cropW = Math.min(source.width, width / scale)
  const cropH = Math.min(source.height, height / scale)
  const cropX = Math.max((source.width - cropW) / 2, 0)
  const cropY = Math.max((source.height - cropH) / 2, 0)

  const texture = scene.textures.createCanvas(fitKey, width, height)
  if (!texture) return null

  const context = texture.getContext()
  context.imageSmoothingEnabled = true
  context.drawImage(
    source,
    cropX,
    cropY,
    cropW,
    cropH,
    0,
    0,
    width,
    height,
  )
  texture.refresh()
  return fitKey
}
