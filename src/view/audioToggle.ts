import Phaser from 'phaser'
import { audio } from './audio.ts'
import { L, VIEW } from './layout.ts'
import { colorToCss } from './presentation.ts'

const TOGGLE_SIZE = L.headerBtnH
const TOGGLE_RIGHT = VIEW.W - L.margin - TOGGLE_SIZE / 2

function labelFor(muted: boolean): string {
  return muted ? '🔇' : '🔊'
}

/**
 * One visible mute control in the top-right corner. It is deliberately drawn
 * here instead of reusing `addOutlineButton`: the toggle itself must stay
 * silent when it turns sound off, while a normal button would click first.
 */
export function addAudioToggle(
  scene: Phaser.Scene,
  x = TOGGLE_RIGHT,
  y = L.headerCenterY,
): Phaser.GameObjects.Container {
  const container = scene.add.container(x, y).setDepth(200)
  const bg = scene.add.graphics()
  const label = scene.add
    .text(0, 0, labelFor(audio.isMuted()), {
      fontFamily: L.family.sans,
      fontSize: '20px',
      color: colorToCss(L.color.ink),
    })
    .setOrigin(0.5)
  const hit = scene.add
    .rectangle(0, 0, TOGGLE_SIZE, TOGGLE_SIZE, 0xffffff, 0.001)
    .setInteractive({ useHandCursor: true })

  container.add([bg, label, hit])

  let hovered = false

  const paint = (): void => {
    const muted = audio.isMuted()
    const tone = muted ? L.color.mute : L.color.gold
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
    label.setText(labelFor(muted))
  }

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
      const muted = audio.toggleMuted()
      // Turning sound on gets a confirmation; turning it off stays silent.
      if (!muted) audio.play('press')
      paint()
    })

  const unsubscribe = audio.subscribe(() => paint())
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe)

  paint()
  return container
}
