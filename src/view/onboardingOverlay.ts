import Phaser from 'phaser'
import { t } from '../i18n.ts'
import { L, VIEW } from './layout.ts'
import {
  onboardingFinal,
  onboardingIntro,
  onboardingTips,
} from './onboarding.ts'
import { colorToCss } from './presentation.ts'
import { markOverlay, revealNewChildren } from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

export interface OnboardingOverlayOptions {
  /** Called once when the modal closes, whatever close route was used. */
  onClose?: () => void
}

const PANEL_W = 1360
const PANEL_H = 720
const PANEL_LEFT = VIEW.W / 2 - PANEL_W / 2
const PANEL_TOP = VIEW.H / 2 - PANEL_H / 2
const PANEL_RIGHT = PANEL_LEFT + PANEL_W
const TEXT_LEFT = PANEL_LEFT + 140
const TEXT_WRAP = PANEL_W - 220
const NUMBER_X = PANEL_LEFT + 90
const MODAL_DEPTH = 2000

/**
 * Shared onboarding modal used both for first-run hints and for the header
 * «?» help button. It only owns its own layer: closing never touches the
 * save, scene or run state. The caller decides what closing means.
 */
export function showOnboardingOverlay(
  scene: Phaser.Scene,
  options: OnboardingOverlayOptions = {},
): void {
  const mark = markOverlay(scene)
  const layer = scene.add.container(0, 0).setDepth(MODAL_DEPTH)

  const scrim = scene.add
    .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.84)
    .setInteractive()
  let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    cleanup()
    layer.destroy(true)
    options.onClose?.()
  }

  scrim.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
    const inside =
      pointer.x >= PANEL_LEFT &&
      pointer.x <= PANEL_RIGHT &&
      pointer.y >= PANEL_TOP &&
      pointer.y <= PANEL_TOP + PANEL_H
    if (!inside) close()
  })
  layer.add(scrim)

  layer.add(
    scene.add
      .rectangle(
        VIEW.W / 2,
        VIEW.H / 2,
        PANEL_W,
        PANEL_H,
        L.color.surface2,
      )
      .setStrokeStyle(3, L.color.gold),
  )

  const title = scene.add
    .text(VIEW.W / 2, 0, t('menu.onboardingTitle'), {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.gold),
    })
    .setOrigin(0.5, 0)
  const intro = scene.add
    .text(VIEW.W / 2, 0, onboardingIntro(), {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.ink),
      align: 'center',
      wordWrap: { width: PANEL_W - 160, useAdvancedWrap: true },
    })
    .setOrigin(0.5, 0)

  const rows = onboardingTips().map((tip, index) => {
    const number = scene.add
      .text(NUMBER_X, 0, `${index + 1}`, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(L.color.xp),
      })
      .setOrigin(0.5, 0)
    const text = scene.add.text(TEXT_LEFT, 0, tip, {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.ink),
      wordWrap: { width: TEXT_WRAP, useAdvancedWrap: true },
    })
    return { number, text, height: Math.max(number.height, text.height) }
  })

  const finalLine = scene.add
    .text(VIEW.W / 2, 0, onboardingFinal(), {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.ink),
      align: 'center',
      wordWrap: { width: PANEL_W - 200, useAdvancedWrap: true },
    })
    .setOrigin(0.5, 0)

  const ROW_GAP = 16
  const TITLE_GAP = 24
  const INTRO_GAP = 22
  const FINAL_GAP = 22
  const BUTTON_GAP = 28
  const BUTTON_H = 58

  const rowsHeight = rows.reduce(
    (total, row, index) => total + row.height + (index > 0 ? ROW_GAP : 0),
    0,
  )
  const totalHeight =
    title.height +
    TITLE_GAP +
    intro.height +
    INTRO_GAP +
    rowsHeight +
    FINAL_GAP +
    finalLine.height +
    BUTTON_GAP +
    BUTTON_H
  let y = VIEW.H / 2 - totalHeight / 2

  title.setY(y)
  y += title.height + TITLE_GAP
  intro.setY(y)
  y += intro.height + INTRO_GAP
  rows.forEach((row, index) => {
    row.number.setY(y)
    row.text.setY(y)
    y += row.height + (index < rows.length - 1 ? ROW_GAP : 0)
  })
  y += FINAL_GAP
  finalLine.setY(y)
  y += finalLine.height + BUTTON_GAP
  const buttonY = y + BUTTON_H / 2

  layer.add([title, intro, finalLine])
  for (const row of rows) layer.add([row.number, row.text])

  const closeX = addOutlineButton(scene, {
    x: PANEL_RIGHT - 58,
    y: PANEL_TOP + 48,
    width: 48,
    height: 42,
    label: '✕',
    fontSize: '22px',
    pressSound: false,
    onClick: close,
  })
  layer.add(closeX.container)

  const understood = addOutlineButton(scene, {
    x: VIEW.W / 2,
    y: buttonY,
    width: 320,
    height: BUTTON_H,
    label: t('menu.understood'),
    primary: true,
    fontSize: L.font.h2,
    onClick: close,
  })
  layer.add(understood.container)

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopImmediatePropagation()
    close()
  }
  const onShutdown = (): void => {
    cleanup()
  }
  const cleanup = (): void => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown, true)
    }
    scene.events.off(Phaser.Scenes.Events.SHUTDOWN, onShutdown)
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown, true)
  }
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, onShutdown)

  revealNewChildren(scene, mark)
}
