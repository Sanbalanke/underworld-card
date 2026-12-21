import Phaser from 'phaser'
import { audio } from './audio.ts'
import { L, TEXT_SHADOW } from './layout.ts'
import { colorToCss } from './presentation.ts'

export interface OutlineButtonConfig {
  x: number
  y: number
  width: number
  height: number
  label: string
  onClick?: () => void
  /** Primary CTAs use the gold token; secondary buttons use neutral. */
  primary?: boolean
  /** Explicit stroke colour for faction/tone-specific buttons. */
  tone?: number
  enabled?: boolean
  /** Active navigation pill: tinted fill plus a bright stroke. */
  active?: boolean
  fontSize?: string
  textColor?: number
  radius?: number
  /** Small right-aligned hint, used by menu actions. */
  note?: string
  noteColor?: number
  /** Cursor shown over a disabled button, e.g. `not-allowed` for stubs. */
  disabledCursor?: string
  /** Play the soft hover tick. Menu actions and top tabs opt in. */
  hoverSound?: boolean
  /** Play the brighter confirm tick on pointerdown. Disabled buttons stay silent. */
  pressSound?: boolean
  /** Optional hover hook for header controls that pair with a tooltip. */
  onHover?: (hovered: boolean) => void
  parent?: Phaser.GameObjects.Container
}

export interface OutlineButtonHandle {
  container: Phaser.GameObjects.Container
  label: Phaser.GameObjects.Text
  setLabel: (text: string) => void
  setEnabled: (enabled: boolean) => void
}

const NEUTRAL = L.color.dim

/**
 * One outline-button style for every scene: transparent/tinted fill, 2px
 * token stroke, centred label, hover glow, press scale, disabled dimming and
 * a visible focus ring while the pointer is over the button.
 */
export function addOutlineButton(
  scene: Phaser.Scene,
  config: OutlineButtonConfig,
): OutlineButtonHandle {
  const width = config.width
  const height = config.height
  const radius = config.radius ?? L.button.radius
  const stroke = L.button.strokeWidth
  const primary = config.primary ?? false
  const tone = config.tone ?? (primary ? L.color.gold : NEUTRAL)
  const baseFont = config.fontSize ?? L.font.body
  let enabled = config.enabled ?? true
  let active = config.active ?? false
  let hovered = false
  let pressed = false

  const container = scene.add.container(config.x, config.y)
  const glow = scene.add.graphics()
  const body = scene.add.graphics()
  const focus = scene.add.graphics()
  const hit = scene.add
    .rectangle(0, 0, width, height, 0xffffff, 0.001)
    .setInteractive({ useHandCursor: true })
  const label = scene.add
    .text(0, 0, config.label, {
      fontFamily: L.family.sans,
      fontSize: baseFont,
      color: colorToCss(config.textColor ?? L.color.ink),
      shadow: TEXT_SHADOW,
    })
    .setOrigin(0.5)

  container.add([glow, body, focus, hit, label])

  if (config.note !== undefined) {
    const note = scene.add
      .text(width / 2 - 18, 0, config.note, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(config.noteColor ?? L.color.mute),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(1, 0.5)
    container.add(note)
  }

  const draw = (): void => {
    const interactive = enabled && !active
    const filled = active || hovered
    const fillAlpha = active
      ? L.button.hoverFillAlpha
      : hovered
        ? L.button.hoverFillAlpha
        : L.button.fillAlpha
    const strokeAlpha = !enabled && !active ? 0.45 : 1
    const strokeColor = active ? tone : enabled ? tone : L.color.mute

    glow.clear()
    if (hovered && interactive) {
      glow.lineStyle(stroke + 6, tone, L.button.glowAlpha)
      glow.strokeRoundedRect(-width / 2, -height / 2, width, height, radius)
      glow.lineStyle(stroke + 12, tone, L.button.glowAlpha * 0.5)
      glow.strokeRoundedRect(-width / 2, -height / 2, width, height, radius)
    } else if (primary && active) {
      glow.lineStyle(stroke + 6, tone, L.button.glowAlpha * 0.8)
      glow.strokeRoundedRect(-width / 2, -height / 2, width, height, radius)
    }

    body.clear()
    body.fillStyle(tone, filled ? fillAlpha : 0)
    body.fillRoundedRect(-width / 2, -height / 2, width, height, radius)
    if (primary) {
      body.fillStyle(tone, 0.06)
      body.fillRoundedRect(
        -width / 2 + 4,
        -height / 2 + 4,
        width - 8,
        height - 8,
        Math.max(radius - 3, 1),
      )
    }
    body.lineStyle(stroke, strokeColor, strokeAlpha)
    body.strokeRoundedRect(-width / 2, -height / 2, width, height, radius)

    focus.clear()
    if (hovered && interactive) {
      focus.lineStyle(3, L.color.gold, L.button.focusAlpha)
      focus.strokeRoundedRect(
        -width / 2 - 5,
        -height / 2 - 5,
        width + 10,
        height + 10,
        radius + 4,
      )
    }

    label.setColor(
      colorToCss(
        active
          ? L.color.gold
          : enabled
            ? (config.textColor ?? (primary ? L.color.ink : L.color.ink))
            : L.color.mute,
      ),
    )
  }

  const paintEnabled = (): void => {
    hit.removeAllListeners()
    if (enabled && !active) {
      hit.setInteractive({ useHandCursor: true })
      if (hit.input) hit.input.cursor = 'pointer'
      hit
        .on('pointerover', () => {
          hovered = true
          config.onHover?.(true)
          if (config.hoverSound) audio.play('hover')
          draw()
        })
        .on('pointerout', () => {
          hovered = false
          pressed = false
          config.onHover?.(false)
          container.setScale(1)
          draw()
        })
        .on('pointerdown', () => {
          pressed = true
          if (config.pressSound !== false) audio.play('press')
          container.setScale(L.button.pressScale)
          draw()
          config.onClick?.()
        })
        .on('pointerup', () => {
          if (!pressed) return
          pressed = false
          container.setScale(1)
          draw()
        })
    } else {
      if (config.disabledCursor !== undefined) {
        hit.setInteractive()
        if (hit.input) hit.input.cursor = config.disabledCursor
      } else {
        hit.disableInteractive()
      }
      if (hovered) config.onHover?.(false)
      hovered = false
      container.setScale(1)
    }
    draw()
  }

  paintEnabled()
  if (config.parent) config.parent.add(container)

  return {
    container,
    label,
    setLabel: (text) => label.setText(text),
    setEnabled: (value) => {
      enabled = value
      if (!value) hovered = false
      paintEnabled()
    },
  }
}
