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

const BG_STATUS = new Map<string, 'loading' | 'ready' | 'missing'>()

const keyFor = (name: SceneBackgroundName): string => `scene-bg-${name}`

/**
 * Optional full-scene background. The gradient and scrim are always drawn so a
 * missing `public/bg/<name>.png` never breaks a scene; when the file exists it
 * is loaded behind the scrim and panels.
 */
export function addSceneBackground(
  scene: Phaser.Scene,
  name: SceneBackgroundName | null,
): void {
  drawFallbackGradient(scene)

  if (name !== null) {
    const key = keyFor(name)
    if (scene.textures.exists(key)) {
      addCoverImage(scene, key)
    } else if (BG_STATUS.get(key) !== 'missing') {
      void loadBackground(scene, name, key)
    }
  }

  scene.add
    .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, L.background.scrimAlpha)
    .setDepth(-2000)

  drawVignette(scene)
}

function drawFallbackGradient(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-3000)
  g.fillGradientStyle(0x1e1833, 0x1e1833, L.color.bg, L.color.bg, 1)
  g.fillRect(0, 0, VIEW.W, VIEW.H)
}

function drawVignette(scene: Phaser.Scene): void {
  const g = scene.add.graphics().setDepth(-1900)
  for (let i = 0; i < 10; i += 1) {
    const inset = i * 26
    const alpha = 0.09 - i * 0.008
    if (alpha <= 0) break
    g.lineStyle(56, 0x000000, alpha)
    g.strokeRect(inset, inset, VIEW.W - inset * 2, VIEW.H - inset * 2)
  }
}

function addCoverImage(scene: Phaser.Scene, key: string): void {
  if (!scene.sys.isActive()) return

  const source = scene.textures.get(key).getSourceImage() as HTMLImageElement
  const imageWidth = source.width || VIEW.W
  const imageHeight = source.height || VIEW.H
  const scale = Math.max(VIEW.W / imageWidth, VIEW.H / imageHeight)

  scene.add
    .image(VIEW.W / 2, VIEW.H / 2, key)
    .setScale(scale)
    .setDepth(-2500)
}

async function loadBackground(
  scene: Phaser.Scene,
  name: SceneBackgroundName,
  key: string,
): Promise<void> {
  BG_STATUS.set(key, 'loading')
  const url = `${import.meta.env.BASE_URL}bg/${name}.png`

  try {
    const response = await fetch(url, { method: 'HEAD' })
    if (!response.ok) {
      BG_STATUS.set(key, 'missing')
      return
    }
  } catch {
    BG_STATUS.set(key, 'missing')
    return
  }

  const image = new Image()
  image.onload = () => {
    BG_STATUS.set(key, 'ready')
    if (!scene.textures.exists(key)) {
      scene.textures.addImage(key, image)
    }
    addCoverImage(scene, key)
  }
  image.onerror = () => {
    BG_STATUS.set(key, 'missing')
  }
  image.src = url
}
