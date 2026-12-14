import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { goalSlots } from '../engine/dungeonMeta.ts'
import type { MetaState } from '../engine/meta.ts'
import { L, TEXT_SHADOW } from './layout.ts'
import { t } from '../i18n.ts'
import { ARTIFACT_GLYPHS, colorToCss } from './presentation.ts'

export interface GoalTrackerRect {
  x: number
  y: number
  width: number
}

const SLOT_GAP = 12
const SLOT_HEIGHT = 116

/**
 * Campaign trophy tracker shared by the menu and the collection panel.
 * Three slots in dungeon order: filled with the artifact when its dungeon boss
 * was defeated, otherwise a silhouette with the dungeon hint.
 */
export function addGoalTracker(
  scene: Phaser.Scene,
  state: MetaState,
  rect: GoalTrackerRect,
): void {
  const slots = goalSlots(state)
  const collected = slots.filter((slot) => slot.owned).length

  scene.add.text(
    rect.x,
    rect.y,
    t('goal.title', { collected, target: balance.goalTarget }),
    {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    },
  )

  if (slots.length === 0) return

  const slotWidth = (rect.width - SLOT_GAP * (slots.length - 1)) / slots.length
  const top = rect.y + 30

  slots.forEach((slot, index) => {
    const x = rect.x + index * (slotWidth + SLOT_GAP)
    const centerX = x + slotWidth / 2
    const color = slot.owned ? L.color.gold : L.color.mute

    scene.add
      .rectangle(x, top, slotWidth, SLOT_HEIGHT, L.color.surface2)
      .setOrigin(0, 0)
      .setStrokeStyle(2, slot.owned ? L.color.gold : L.color.line)

    scene.add
      .text(centerX, top + 30, slot.owned ? ARTIFACT_GLYPHS[slot.artifactId] : '?', {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(color),
      })
      .setOrigin(0.5)

    scene.add
      .text(
        centerX,
        top + 58,
        slot.owned ? t('artifact.' + slot.artifactId) : t('goal.notFound'),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(slot.owned ? L.color.ink : L.color.mute),
        },
      )
      .setOrigin(0.5, 0)

    scene.add
      .text(centerX, top + 82, t('dungeon.' + slot.dungeonId), {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.dim),
        align: 'center',
        wordWrap: { width: slotWidth - 8, useAdvancedWrap: true },
      })
      .setOrigin(0.5, 0)
  })
}
