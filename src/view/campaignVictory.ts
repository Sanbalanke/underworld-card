import Phaser from 'phaser'
import { goalSlots } from '../engine/dungeonMeta.ts'
import type { MetaState } from '../engine/meta.ts'
import { L, VIEW } from './layout.ts'
import { colorToCss } from './presentation.ts'
import { addGoalTracker } from './goalTracker.ts'

export interface CampaignVictoryStats {
  gold?: number
  stones?: number
}

export interface CampaignVictoryActions {
  menu: () => void
  collection: () => void
}

/**
 * One-shot campaign overlay. The caller is responsible for consuming
 * `campaignWon`; this helper only renders the trophy summary and exits.
 */
export function addCampaignVictoryOverlay(
  scene: Phaser.Scene,
  state: MetaState,
  stats: CampaignVictoryStats,
  actions: CampaignVictoryActions,
): void {
  const slots = goalSlots(state)
  const collected = slots.filter((slot) => slot.owned).length

  scene.add
    .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.86)
    .setInteractive()
  scene.add
    .rectangle(VIEW.W / 2, VIEW.H / 2, 980, 760, L.color.surface2)
    .setStrokeStyle(3, L.color.gold)

  scene.add
    .text(VIEW.W / 2, VIEW.H / 2 - 300, 'Кампания пройдена', {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.gold),
    })
    .setOrigin(0.5)
  scene.add
    .text(
      VIEW.W / 2,
      VIEW.H / 2 - 252,
      `${collected} артефакта собраны · боссы всех данжей повержены`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
      },
    )
    .setOrigin(0.5)

  addGoalTracker(scene, state, {
    x: VIEW.W / 2 - 420,
    y: VIEW.H / 2 - 170,
    width: 840,
  })

  scene.add
    .text(VIEW.W / 2, VIEW.H / 2 + 16, `Забегов: ${collected} · Боссов: ${collected}`, {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.ink),
    })
    .setOrigin(0.5)

  if (stats.gold !== undefined || stats.stones !== undefined) {
    scene.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 + 52,
        `Золото: +${stats.gold ?? 0} · Камни: +${stats.stones ?? 0} ◆`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.gold),
        },
      )
      .setOrigin(0.5)
  }

  scene.add
    .text(VIEW.W / 2, VIEW.H / 2 + 96, 'Можно продолжать забеги — цель уже выполнена.', {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.mute),
    })
    .setOrigin(0.5)

  addOverlayButton(scene, VIEW.W / 2 - 150, VIEW.H / 2 + 260, 'В меню', true, actions.menu)
  addOverlayButton(
    scene,
    VIEW.W / 2 + 150,
    VIEW.H / 2 + 260,
    'В коллекцию',
    false,
    actions.collection,
  )
}

function addOverlayButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  label: string,
  primary: boolean,
  onClick: () => void,
): void {
  scene.add
    .rectangle(x, y, 260, 58, primary ? L.color.accent : L.color.surface)
    .setStrokeStyle(2, primary ? L.color.gold : L.color.line)
    .setInteractive({ useHandCursor: true })
    .on('pointerdown', onClick)

  scene.add
    .text(x, y, label, {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(primary ? L.color.ink : L.color.dim),
    })
    .setOrigin(0.5)
}
