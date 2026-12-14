import Phaser from 'phaser'
import { goalSlots } from '../engine/dungeonMeta.ts'
import type { MetaState } from '../engine/meta.ts'
import { audio } from './audio.ts'
import { L, VIEW } from './layout.ts'
import { colorToCss } from './presentation.ts'
import { t } from '../i18n.ts'
import { addGoalTracker } from './goalTracker.ts'
import { markOverlay, revealNewChildren } from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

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
  const mark = markOverlay(scene)
  audio.play('victory')

  scene.add
    .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.86)
    .setInteractive()
  scene.add
    .rectangle(VIEW.W / 2, VIEW.H / 2, 980, 760, L.color.surface2)
    .setStrokeStyle(L.panel.strongStrokeWidth, L.color.gold)

  scene.add
    .text(VIEW.W / 2, VIEW.H / 2 - 300, t('campaign.title'), {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.gold),
    })
    .setOrigin(0.5)
  scene.add
    .text(
      VIEW.W / 2,
      VIEW.H / 2 - 252,
      t('campaign.subtitle', { count: collected }),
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
    .text(VIEW.W / 2, VIEW.H / 2 + 16, t('campaign.runs', { runs: collected, bosses: collected }), {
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
        t('campaign.loot', { gold: stats.gold ?? 0, stones: stats.stones ?? 0 }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.gold),
        },
      )
      .setOrigin(0.5)
  }

  scene.add
    .text(VIEW.W / 2, VIEW.H / 2 + 96, t('campaign.continue'), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.mute),
    })
    .setOrigin(0.5)

  addOverlayButton(scene, VIEW.W / 2 - 150, VIEW.H / 2 + 260, t('campaign.menu'), true, actions.menu)
  addOverlayButton(
    scene,
    VIEW.W / 2 + 150,
    VIEW.H / 2 + 260,
    t('campaign.collection'),
    false,
    actions.collection,
  )
  revealNewChildren(scene, mark)
}

function addOverlayButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  label: string,
  primary: boolean,
  onClick: () => void,
): void {
  addOutlineButton(scene, {
    x,
    y,
    width: 260,
    height: 58,
    label,
    primary,
    onClick,
  })
}
