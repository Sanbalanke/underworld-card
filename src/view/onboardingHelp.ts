import Phaser from 'phaser'
import { t } from '../i18n.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { showOnboardingOverlay } from './onboardingOverlay.ts'
import { colorToCss } from './presentation.ts'
import { addOutlineButton } from './uiButton.ts'

const HELP_SIZE = L.headerBtnH

/** Centre of the header «?» button, immediately left of the RU/EN toggle. */
export const HELP_BUTTON_X =
  VIEW.W -
  L.margin -
  L.headerBtnH / 2 -
  (L.headerBtnH + L.headerToggleGap) * 2
/** Left edge of the «?» button; other header controls can reserve space up to it. */
export const HELP_BUTTON_LEFT = HELP_BUTTON_X - HELP_SIZE / 2

/**
 * Shared header «?» control. Hovering shows the «Первые шаги» tooltip and a
 * click opens the same onboarding overlay over the current scene without
 * touching the first-run save flag or scene/run state.
 */
export function addOnboardingHelpButton(
  scene: Phaser.Scene,
  x = HELP_BUTTON_X,
  y = L.headerCenterY,
): Phaser.GameObjects.Container {
  const tooltip = scene.add
    .container(x, y + HELP_SIZE / 2 + 8)
    .setDepth(201)
  const tooltipText = scene.add
    .text(0, 0, t('menu.onboardingTooltip'), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.ink),
      backgroundColor: colorToCss(L.color.surface2),
      padding: { x: 10, y: 5 },
      shadow: TEXT_SHADOW,
    })
    .setOrigin(0.5, 0)
  tooltip.add(tooltipText)
  tooltip.setVisible(false)

  let modalOpen = false
  const button = addOutlineButton(scene, {
    x,
    y,
    width: HELP_SIZE,
    height: HELP_SIZE,
    label: t('menu.onboardingButton'),
    fontSize: L.font.h2,
    hoverSound: true,
    onHover: (hovered) => {
      tooltip.setVisible(hovered && !modalOpen)
    },
    onClick: () => {
      tooltip.setVisible(false)
      if (modalOpen) return
      modalOpen = true
      showOnboardingOverlay(scene, {
        onClose: () => {
          modalOpen = false
        },
      })
    },
  })
  button.container.setDepth(200)
  return button.container
}
