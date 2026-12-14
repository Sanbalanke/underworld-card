import Phaser from 'phaser'
import { MetaStore } from '../engine/meta.ts'
import { t } from '../i18n.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { addCampaignVictoryOverlay } from './campaignVictory.ts'
import { MENU_TITLE } from './menuLayout.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import {
  completeOnboarding,
  needsOnboarding,
  onboardingTips,
} from './onboarding.ts'
import { colorToCss } from './presentation.ts'
import { addGoalTracker } from './goalTracker.ts'
import { addAudioToggle } from './audioToggle.ts'
import { addLocaleToggle } from './localeToggle.ts'
import { SCENES, menuActions, type MenuAction } from './routing.ts'
import { addSceneBackground, preloadSceneBackground } from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import {
  beginScene,
  markOverlay,
  restartScene,
  revealNewChildren,
  startScene,
} from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

const BUTTON_WIDTH = 560
const BUTTON_HEIGHT = 64
const BUTTON_GAP = L.gap
const BUTTON_TOP = 300
/** Frame-less menu composition: title, centered button column, tracker below. */
const WARNING_Y = 232
const CONTENT_WIDTH = 980
/** Goal tracker block: 30px heading + 116px slots. */
const TRACKER_HEIGHT = 146
const TRACKER_Y = VIEW.H - L.margin * 2 - TRACKER_HEIGHT

/**
 * Main menu and the single entry point of the meta-cycle. Routing and menu
 * labels come from `routing.ts`; run persistence stays in `MetaStore`.
 */
export class MenuScene extends Phaser.Scene {
  private store!: MetaStore

  constructor() {
    super(SCENES.menu)
  }

  preload(): void {
    preloadSceneBackground(this, 'menu')
    preloadCardArt(this)
  }

  create(): void {
    beginScene(this)
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)

    this.buildBackground()
    this.buildTitle()
    this.buildButtons()
    this.buildGoalTracker()
    this.buildWarning()
    addAudioToggle(this)
    addLocaleToggle(this)

    if (this.store.state.campaignWon) {
      this.buildCampaignVictory()
    } else if (needsOnboarding(this.store.state)) {
      this.buildOnboarding()
    }
  }

  /**
   * A reload can land on the menu after the third trophy was awarded but before
   * the victory screen was shown. Consume the flag here so it still appears
   * exactly once and survives a restart.
   */
  private buildCampaignVictory(): void {
    this.store.decide((state) => {
      state.campaignWon = false
    })
    addCampaignVictoryOverlay(this, this.store.state, {}, {
      menu: () => restartScene(this),
      collection: () => startScene(this, SCENES.collection),
    })
  }

  private buildWarning(): void {
    if (!this.store.warning) return

    this.add
      .text(VIEW.W / 2, WARNING_Y, t('meta.incompatibleSave'), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.warning),
        wordWrap: { width: CONTENT_WIDTH - 80, useAdvancedWrap: true },
        shadow: TEXT_SHADOW,
      })
      .setOrigin(0.5)
  }

  private buildBackground(): void {
    addSceneBackground(this, 'menu')
  }

  private buildTitle(): void {
    this.add
      .text(VIEW.W / 2, MENU_TITLE.y, 'Underworld Card', {
        fontFamily: L.family.serif,
        fontSize: `${MENU_TITLE.fontSize}px`,
        color: colorToCss(L.color.gold),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(0.5)
  }

  private buildButtons(): void {
    const actions = menuActions(this.store.state)

    actions.forEach((action, index) => {
      const y = BUTTON_TOP + index * (BUTTON_HEIGHT + BUTTON_GAP)
      this.buildButton(action, y)
    })
  }

  private buildGoalTracker(): void {
    addGoalTracker(this, this.store.state, {
      x: (VIEW.W - CONTENT_WIDTH) / 2,
      y: TRACKER_Y,
      width: CONTENT_WIDTH,
    })
  }

  private buildButton(action: MenuAction, y: number): void {
    const enabled = action.target !== null || action.id === 'new-game'
    const stub = action.id === 'settings'
    addOutlineButton(this, {
      x: VIEW.W / 2,
      y,
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
      label: action.label,
      note: action.note ?? undefined,
      enabled,
      tone: enabled ? L.color.dim : L.color.mute,
      fontSize: L.font.h2,
      textColor: enabled ? L.color.ink : L.color.mute,
      disabledCursor: stub ? 'not-allowed' : undefined,
      hoverSound: true,
      onClick: stub ? undefined : () => this.activate(action),
    })
  }

  private activate(action: MenuAction): void {
    if (action.id === 'new-game') {
      this.confirmReset()
      return
    }

    if (action.target !== null) startScene(this, action.target)
  }

  /** Explicit confirmation before wiping the save from the menu. */
  private confirmReset(): void {
    const mark = markOverlay(this)
    const layer = this.add.container(0, 0).setDepth(100)
    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.66)
        .setInteractive(),
    )
    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, 760, 320, L.color.surface2, 0.96)
        .setStrokeStyle(2, L.color.gold),
    )
    layer.add(
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 84, t('menu.resetTitle'), {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(L.color.gold),
          shadow: TEXT_SHADOW,
        })
        .setOrigin(0.5),
    )
    layer.add(
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 28,
          t('menu.resetBody'),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.dim),
          },
        )
        .setOrigin(0.5),
    )

    const cancel = addOutlineButton(this, {
      x: VIEW.W / 2 - 130,
      y: VIEW.H / 2 + 82,
      width: 220,
      height: 56,
      label: t('menu.cancel'),
      fontSize: L.font.h2,
      onClick: () => layer.destroy(true),
    })
    const reset = addOutlineButton(this, {
      x: VIEW.W / 2 + 130,
      y: VIEW.H / 2 + 82,
      width: 220,
      height: 56,
      label: t('menu.confirmReset'),
      primary: true,
      fontSize: L.font.h2,
      onClick: () => {
        this.store.newGame()
        restartScene(this)
      },
    })
    layer.add(cancel.container)
    layer.add(reset.container)
    revealNewChildren(this, mark)
  }

  private buildOnboarding(): void {
    const mark = markOverlay(this)
    const layer = this.add.container(0, 0)
    const dim = this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.84)
      .setInteractive()
    layer.add(dim)

    const panel = this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 1120, 560, L.color.surface2)
      .setStrokeStyle(3, L.color.gold)
    layer.add(panel)

    layer.add(
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 216, t('menu.onboardingTitle'), {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0.5),
    )

    const top = VIEW.H / 2 - 148
    const step = 104

    onboardingTips().forEach((tip, index) => {
      layer.add(
        this.add
          .text(VIEW.W / 2 - 470, top + index * step, `${index + 1}`, {
            fontFamily: L.family.serif,
            fontSize: L.font.title,
            color: colorToCss(L.color.xp),
          })
          .setOrigin(0.5, 0),
      )
      layer.add(
        this.add.text(VIEW.W / 2 - 420, top + index * step, tip, {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.ink),
          wordWrap: { width: 860, useAdvancedWrap: true },
        }),
      )
    })

    const button = addOutlineButton(this, {
      x: VIEW.W / 2,
      y: VIEW.H / 2 + 196,
      width: 320,
      height: 58,
      label: t('menu.understood'),
      primary: true,
      fontSize: L.font.h2,
      onClick: () => {
        completeOnboarding(this.store.state)
        this.store.save()
        layer.destroy(true)
      },
    })
    layer.add(button.container)
    revealNewChildren(this, mark)
  }
}
