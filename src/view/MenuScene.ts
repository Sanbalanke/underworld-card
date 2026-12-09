import Phaser from 'phaser'
import { MetaStore } from '../engine/meta.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { addCampaignVictoryOverlay } from './campaignVictory.ts'
import { MENU_PANEL, MENU_SUBTITLE, MENU_TITLE, menuPanelRect } from './menuLayout.ts'
import { L, VIEW } from './layout.ts'
import { addSceneNav } from './navBar.ts'
import {
  ONBOARDING_TIPS,
  completeOnboarding,
  needsOnboarding,
} from './onboarding.ts'
import { colorToCss } from './presentation.ts'
import { SCENES, menuActions, type MenuAction } from './routing.ts'
import { addGoalTracker } from './goalTracker.ts'
import { addSceneBackground, preloadSceneBackground } from './sceneBackground.ts'
import { addOutlineButton } from './uiButton.ts'

const BUTTON_WIDTH = 560
const BUTTON_HEIGHT = 64
const BUTTON_GAP = 18
const BUTTON_TOP = 300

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
  }

  create(): void {
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)

    this.buildBackground()
    this.buildTitle()
    addSceneNav(this, SCENES.menu)
    this.buildButtons()
    this.buildGoalTracker()
    this.buildWarning()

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
      menu: () => this.scene.restart(),
      collection: () => this.scene.start(SCENES.collection),
    })
  }

  private buildWarning(): void {
    if (!this.store.warning) return

    this.add
      .text(VIEW.W / 2, 246, this.store.warning, {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.warning),
        wordWrap: { width: MENU_PANEL.width - 80, useAdvancedWrap: true },
      })
      .setOrigin(0.5)
  }

  private buildBackground(): void {
    addSceneBackground(this, 'menu')
    const panel = menuPanelRect()
    this.add
      .rectangle(
        panel.x + panel.width / 2,
        panel.y + panel.height / 2,
        MENU_PANEL.width,
        MENU_PANEL.height,
        L.color.surface,
        L.background.panelAlpha,
      )
      .setStrokeStyle(2, L.color.line)
  }

  private buildTitle(): void {
    this.add
      .text(VIEW.W / 2, MENU_TITLE.y, 'Underworld Card', {
        fontFamily: L.family.serif,
        fontSize: `${MENU_TITLE.fontSize}px`,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)

    this.add
      .text(VIEW.W / 2, MENU_SUBTITLE.y, 'Мета-цикл: отряд, коллекция, магазин и подземелья', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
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
    const panel = menuPanelRect()
    addGoalTracker(this, this.store.state, {
      x: panel.x + 80,
      y: 790,
      width: panel.width - 160,
    })
  }

  private buildButton(action: MenuAction, y: number): void {
    const active = action.target !== null || action.id === 'new-game'
    addOutlineButton(this, {
      x: VIEW.W / 2,
      y,
      width: BUTTON_WIDTH,
      height: BUTTON_HEIGHT,
      label: action.label,
      note: action.note ?? undefined,
      enabled: active,
      tone: active ? L.color.dim : L.color.mute,
      fontSize: L.font.h2,
      textColor: active ? L.color.ink : L.color.mute,
      onClick: () => this.activate(action),
    })
  }

  private activate(action: MenuAction): void {
    if (action.id === 'new-game') {
      this.store.newGame()
      this.scene.restart()
      return
    }

    if (action.target !== null) this.scene.start(action.target)
  }

  private buildOnboarding(): void {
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
        .text(VIEW.W / 2, VIEW.H / 2 - 216, 'Первые шаги', {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0.5),
    )

    const top = VIEW.H / 2 - 148
    const step = 104

    ONBOARDING_TIPS.forEach((tip, index) => {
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
      label: 'Понятно',
      primary: true,
      fontSize: L.font.h2,
      onClick: () => {
        completeOnboarding(this.store.state)
        this.store.save()
        layer.destroy(true)
      },
    })
    layer.add(button.container)
  }
}
