import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import type { Side } from '../engine/combat.ts'
import {
  ACTION_SLOT,
  DICE_ACTIONS,
  abilityAvailable,
  actionAffordable,
  actionDice,
  canConfirm,
  counters,
  enemyPower,
  previewAttack,
  previewDefense,
  setDie,
  type DiceActionId,
  type DiceCombatState,
} from '../engine/diceCombat.ts'
import { t, traitName } from '../i18n.ts'
import { CardView, type CardVM } from './CardView.ts'
import { L, VIEW } from './layout.ts'
import { HELP_BUTTON_LEFT } from './onboardingHelp.ts'
import { colorToCss, type SideNames } from './presentation.ts'
import { addOutlineButton } from './uiButton.ts'

const CARD_W = L.actionCardW
const CARD_H = L.actionCardH
const CARD_GAP = L.actionCardGap
const CARD_STEP = CARD_W + CARD_GAP
const ROW_X = 61
const ROW_Y = 700
const ROW_W = 1798
const ROW_H = CARD_H + 12
const SCROLL_H = 6
const DIE_SIZE = L.dieSize
const MINI_DIE = L.miniDieSize
const CARD_TITLE_FONT = L.font.actionTitle
const CARD_PREVIEW_FONT = L.font.actionPreview
const CARD_DESC_FONT = L.font.actionDesc
const CARD_SLOT_FONT = L.font.actionMeta
const CARD_TITLE_Y = 30
const CARD_META_Y = 60
const CARD_DESC_Y = 86
const CARD_PREVIEW_Y = 178
const CARD_CHIP_Y = CARD_H - 28

const HEADER_HELP_W = 172
const HEADER_SPEED_W = 150
const HEADER_SPEED_X =
  HELP_BUTTON_LEFT - L.headerBtnGap - HEADER_SPEED_W / 2
const HEADER_HELP_X =
  HEADER_SPEED_X - HEADER_SPEED_W / 2 - L.headerBtnGap - HEADER_HELP_W / 2

const ACTION_COLOR: Record<DiceActionId, number> = {
  fast: 0x4cc3ff,
  power: 0xd9534f,
  parry: 0x5ac26f,
  dodge: 0xd9b45a,
  recovery: 0x8fbf8a,
  ability: 0xb58cff,
  peek: 0xe0a63c,
  reroll: 0xa79fc4,
}

const TRAIT_KEYS: Record<string, string> = {
  light: 'suppress',
  darkness: 'revive',
  horde: 'berserk',
  demon: 'steal',
}

const FULL_CARD_SCALE = 1
const PLAYER_CARD = { x: 100, y: 190, scale: FULL_CARD_SCALE }
const ENEMY_CARD = { x: 1520, y: 190, scale: FULL_CARD_SCALE }
const CONTROL_CARD = {
  x: 420,
  y: 190,
  w: L.controlCardW,
  h: L.controlCardH,
}
const INTENT_CARD = {
  x: 1200,
  y: 190,
  w: L.intentCardW,
  h: L.intentCardH,
}
const TRAY_RECT = {
  x: CONTROL_CARD.x + 14,
  y: CONTROL_CARD.y + 180,
  w: CONTROL_CARD.w - 28,
  h: 142,
}
const TRAY_SLOT_X = [
  CONTROL_CARD.x + 62,
  CONTROL_CARD.x + 150,
  CONTROL_CARD.x + 238,
]
const TRAY_SLOT_Y = CONTROL_CARD.y + 250
const CONTROL_Y = {
  title: CONTROL_CARD.y + 26,
  staminaLabel: CONTROL_CARD.y + 52,
  staminaBar: CONTROL_CARD.y + 64,
  breakLabel: CONTROL_CARD.y + 124,
  breakBar: CONTROL_CARD.y + 136,
  doubleHit: CONTROL_CARD.y + 170,
  trayTitle: CONTROL_CARD.y + 194,
  hint: CONTROL_CARD.y + 302,
  confirm: CONTROL_CARD.y + 381,
}
const INTENT_Y = {
  name: INTENT_CARD.y + 24,
  trait: INTENT_CARD.y + 48,
  staminaLabel: INTENT_CARD.y + 68,
  staminaBar: INTENT_CARD.y + 80,
  diceLabel: INTENT_CARD.y + 112,
  dice: INTENT_CARD.y + 154,
  mark: INTENT_CARD.y + 190,
  attack: INTENT_CARD.y + 240,
  defense: INTENT_CARD.y + 288,
  recovery: INTENT_CARD.y + 336,
}

export interface DiceDuelScreenOptions {
  layer: Phaser.GameObjects.Container
  state: DiceCombatState
  nodeType: 'enemy' | 'boss'
  column: number
  names: SideNames
  playerVm: (hpOverride?: number) => CardVM
  enemyVm: (hpOverride?: number) => CardVM
  speed: number
  onToggleSpeed: () => void
  onChange: () => void
  onConfirm: () => void
  /** Optional title override (tournament battle header). */
  title?: string
  /** Optional secondary line under the title (tournament bank/bet/swaps). */
  subtitle?: string
}

export interface DiceDuelRefreshOptions {
  hp?: Partial<Record<Side, number>>
  active?: Side | null
}

interface FloatEntry {
  text: Phaser.GameObjects.Text
  tween: Phaser.Tweens.Tween
}

export class DiceDuelView {
  private readonly scene: Phaser.Scene
  private readonly options: DiceDuelScreenOptions
  private readonly state: DiceCombatState
  private readonly layer: Phaser.GameObjects.Container
  private readonly cardsContainer: Phaser.GameObjects.Container
  private readonly intentContainer: Phaser.GameObjects.Container
  private readonly arenaContainer: Phaser.GameObjects.Container
  private readonly controlContainer: Phaser.GameObjects.Container
  private readonly floaterContainer: Phaser.GameObjects.Container
  private readonly helpContainer: Phaser.GameObjects.Container
  private readonly playerCard: CardView
  private readonly enemyCard: CardView
  private readonly scrollTrack: Phaser.GameObjects.Rectangle
  private readonly scrollThumb: Phaser.GameObjects.Rectangle
  private readonly scrollZone: Phaser.GameObjects.Zone
  private readonly confirm: ReturnType<typeof addOutlineButton>
  private readonly speedButton: ReturnType<typeof addOutlineButton>
  private readonly subtitleText: Phaser.GameObjects.Text | null = null
  private readonly floats = new Set<FloatEntry>()

  private speed: number
  private scroll = 0
  private selectedDie: number | null = null
  private busy = false
  private destroyed = false
  private helpOpen = false
  private dragging = false
  private dragStartX = 0
  private dragStartScroll = 0
  private pressDie: { index: number; x: number; y: number; moved: boolean } | null = null
  private dragGhost: Phaser.GameObjects.Container | null = null

  constructor(scene: Phaser.Scene, options: DiceDuelScreenOptions) {
    this.scene = scene
    this.options = options
    this.state = options.state
    this.layer = options.layer
    this.speed = options.speed

    const backdrop = scene.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 1880, 1054, L.color.surface)
      .setStrokeStyle(
        L.panel.strongStrokeWidth,
        options.nodeType === 'boss' ? L.color.danger : L.color.line,
      )
    this.layer.add(backdrop)
    this.layer.add(
      scene.add
        .text(
          VIEW.W / 2,
          44,
          options.title ??
            (options.nodeType === 'boss'
              ? t('map.bossTitle', { column: options.column })
              : t('map.duelTitle', { column: options.column })),
          {
            fontFamily: L.family.serif,
            fontSize: L.font.title,
            color: colorToCss(
              options.nodeType === 'boss' ? L.color.danger : L.color.gold,
            ),
          },
        )
        .setOrigin(0.5),
    )
    if (options.subtitle) {
      this.subtitleText = scene.add
        .text(VIEW.W / 2, 86, options.subtitle, {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.dim),
        })
        .setOrigin(0.5)
      this.layer.add(this.subtitleText)
    }

    // Help/speed share the header baseline with RU/EN and mute.
    addOutlineButton(scene, {
      x: HEADER_HELP_X,
      y: L.headerCenterY,
      width: HEADER_HELP_W,
      height: L.headerBtnH,
      label: `? ${t('dice.helpButton')}`,
      parent: this.layer,
      pressSound: false,
      onClick: () => this.toggleHelp(),
    })

    this.speedButton = addOutlineButton(scene, {
      x: HEADER_SPEED_X,
      y: L.headerCenterY,
      width: HEADER_SPEED_W,
      height: L.headerBtnH,
      label: t('map.speedLabel', { speed: this.speed }),
      parent: this.layer,
      pressSound: false,
      onClick: () => options.onToggleSpeed(),
    })

    // Control and intent cards match the full CardView footprint (300×420).
    const panelFrames = scene.add.graphics()
    panelFrames.fillStyle(L.color.surface2, 1)
    panelFrames.fillRoundedRect(
      CONTROL_CARD.x,
      CONTROL_CARD.y,
      CONTROL_CARD.w,
      CONTROL_CARD.h,
      16,
    )
    panelFrames.lineStyle(L.panel.strokeWidth, L.color.line, 1)
    panelFrames.strokeRoundedRect(
      CONTROL_CARD.x,
      CONTROL_CARD.y,
      CONTROL_CARD.w,
      CONTROL_CARD.h,
      16,
    )
    panelFrames.fillStyle(L.color.surface2, 1)
    panelFrames.fillRoundedRect(
      INTENT_CARD.x,
      INTENT_CARD.y,
      INTENT_CARD.w,
      INTENT_CARD.h,
      16,
    )
    panelFrames.lineStyle(L.panel.strokeWidth, L.color.line, 1)
    panelFrames.strokeRoundedRect(
      INTENT_CARD.x,
      INTENT_CARD.y,
      INTENT_CARD.w,
      INTENT_CARD.h,
      16,
    )
    this.layer.add(panelFrames)

    this.playerCard = new CardView(
      scene,
      PLAYER_CARD.x,
      PLAYER_CARD.y,
      options.playerVm(),
      PLAYER_CARD.scale,
    )
    this.enemyCard = new CardView(
      scene,
      ENEMY_CARD.x,
      ENEMY_CARD.y,
      options.enemyVm(),
      ENEMY_CARD.scale,
    )
    this.layer.add(this.playerCard)
    this.layer.add(this.enemyCard)

    this.intentContainer = scene.add.container(0, 0)
    this.arenaContainer = scene.add.container(0, 0)
    this.controlContainer = scene.add.container(0, 0)
    this.layer.add(this.intentContainer)
    this.layer.add(this.arenaContainer)

    // Returning a selected/placed die to the control-card tray.
    const trayZone = scene.add
      .zone(
        TRAY_RECT.x + TRAY_RECT.w / 2,
        TRAY_RECT.y + TRAY_RECT.h / 2,
        TRAY_RECT.w,
        TRAY_RECT.h,
      )
      .setOrigin(0.5)
      .setInteractive()
    trayZone.on('pointerdown', () => this.handleTrayClick())
    this.layer.add(trayZone)
    this.layer.add(this.controlContainer)

    this.confirm = addOutlineButton(scene, {
      x: CONTROL_CARD.x + CONTROL_CARD.w / 2,
      y: CONTROL_Y.confirm,
      width: CONTROL_CARD.w - 32,
      height: 46,
      label: t('dice.confirm'),
      primary: true,
      enabled: false,
      disabledCursor: 'not-allowed',
      pressSound: true,
      parent: this.layer,
      onClick: () => {
        if (this.helpOpen || this.busy || !canConfirm(this.state)) return
        this.options.onConfirm()
      },
    })

    // Highlight frames for turn indication.
    const frameFor = (
      card: { x: number; y: number; scale: number },
    ): Phaser.GameObjects.Rectangle =>
      scene.add
        .rectangle(
          card.x + (L.cardW * card.scale) / 2,
          card.y + (L.cardH * card.scale) / 2,
          L.cardW * card.scale + 16,
          L.cardH * card.scale + 16,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0)
    this.turnFrames = {
      player: frameFor(PLAYER_CARD),
      enemy: frameFor(ENEMY_CARD),
    }
    this.layer.add(this.turnFrames.player)
    this.layer.add(this.turnFrames.enemy)

    // Action card row with horizontal scrolling only as a narrow fallback.
    // All 8 cards fit at 1920 without clipping or a visible scrollbar. The
    // mask leaves padding around the cards so top strokes, titles and costs
    // stay fully visible (CBT-06).
    const maskY = ROW_Y - 8
    this.cardsContainer = scene.add.container(ROW_X, ROW_Y)
    Phaser.Actions.AddMaskShape(this.cardsContainer, {
      shape: 'rectangle',
      region: new Phaser.Geom.Rectangle(ROW_X - 8, maskY, ROW_W + 16, ROW_H + 16),
    })
    this.layer.add(this.cardsContainer)

    this.scrollTrack = scene.add
      .rectangle(
        ROW_X + ROW_W / 2,
        ROW_Y + ROW_H + SCROLL_H,
        ROW_W,
        SCROLL_H,
        L.scroll.track,
      )
      .setOrigin(0.5)
    this.scrollThumb = scene.add
      .rectangle(
        ROW_X,
        ROW_Y + ROW_H + SCROLL_H,
        SCROLL_H,
        SCROLL_H,
        L.color.mute,
      )
      .setOrigin(0, 0.5)
    this.scrollZone = scene.add
      .zone(ROW_X + ROW_W / 2, ROW_Y + ROW_H + SCROLL_H, ROW_W, SCROLL_H + 14)
      .setOrigin(0.5)
    this.scrollZone.setInteractive()
    this.scrollZone.input!.cursor = 'pointer'
    this.layer.add(this.scrollTrack)
    this.layer.add(this.scrollThumb)
    this.layer.add(this.scrollZone)

    this.floaterContainer = scene.add.container(0, 0)
    this.layer.add(this.floaterContainer)

    this.helpContainer = this.buildHelpOverlay()
    this.layer.add(this.helpContainer)
    this.layer.bringToTop(this.helpContainer)
    this.helpContainer.setVisible(false)

    this.scrollZone.on('pointerdown', (pointer: Phaser.Input.Pointer) =>
      this.startScrollDrag(pointer),
    )
    scene.input.on('wheel', this.onWheel)
    scene.input.on('pointermove', this.onPointerMove)
    scene.input.on('pointerup', this.onPointerUp)
    scene.input.on('pointerupoutside', this.onPointerUp)
    scene.input.keyboard?.on('keydown', this.onKeyDown)

    // Give the stage a first render before announcing the screen.
    this.refresh()
  }

  private turnFrames!: Record<Side, Phaser.GameObjects.Rectangle>

  private maxScroll(): number {
    const total = DICE_ACTIONS.length * CARD_STEP - CARD_GAP
    return Math.max(0, total - ROW_W)
  }

  private buildHelpOverlay(): Phaser.GameObjects.Container {
    const scene = this.scene
    const container = scene.add.container(0, 0)
    container.setDepth(1000)

    const panelW = 920
    const panelH = 720
    const panelX = VIEW.W / 2
    const panelY = VIEW.H / 2
    const panelLeft = panelX - panelW / 2
    const panelTop = panelY - panelH / 2

    const scrim = scene.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x05030a, 0.78)
      .setInteractive()
    scrim.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const inside =
        pointer.x >= panelLeft &&
        pointer.x <= panelLeft + panelW &&
        pointer.y >= panelTop &&
        pointer.y <= panelTop + panelH
      if (!inside) this.closeHelp()
    })
    container.add(scrim)

    const g = scene.add.graphics()
    g.fillStyle(L.color.surface, 0.98)
    g.fillRoundedRect(panelLeft, panelTop, panelW, panelH, L.panel.radius + 4)
    g.lineStyle(L.panel.strongStrokeWidth, L.color.gold, 1)
    g.strokeRoundedRect(panelLeft, panelTop, panelW, panelH, L.panel.radius + 4)
    g.lineStyle(1, L.color.line, 1)
    g.lineBetween(
      panelLeft + 32,
      panelTop + 92,
      panelLeft + panelW - 32,
      panelTop + 92,
    )
    container.add(g)

    const blocker = scene.add
      .rectangle(panelX, panelY, panelW, panelH, 0xffffff, 0.001)
      .setInteractive()
    blocker.on('pointerdown', () => {
      // Keep clicks inside the modal from bubbling to the scrim.
    })
    container.add(blocker)

    container.add(
      scene.add
        .text(panelLeft + 40, panelTop + 48, t('dice.help.title'), {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0, 0.5),
    )

    addOutlineButton(scene, {
      x: panelLeft + panelW - 58,
      y: panelTop + 48,
      width: 48,
      height: 42,
      label: '✕',
      fontSize: '22px',
      pressSound: false,
      parent: container,
      onClick: () => this.closeHelp(),
    })

    const sections: Array<[string, string]> = [
      ['dice.help.countersTitle', 'dice.help.countersText'],
      ['dice.help.focusTitle', 'dice.help.focusText'],
      ['dice.help.placementTitle', 'dice.help.placementText'],
      ['dice.help.staminaTitle', 'dice.help.staminaText'],
    ]
    const textX = panelLeft + 40
    const wrapW = panelW - 80
    let y = panelTop + 128
    for (const [titleKey, bodyKey] of sections) {
      container.add(
        scene.add
          .text(textX, y, t(titleKey), {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0, 0),
      )
      y += 34
      const body = scene.add
        .text(textX, y, t(bodyKey), {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.ink),
          wordWrap: { width: wrapW, useAdvancedWrap: true },
          lineSpacing: 4,
        })
        .setOrigin(0, 0)
      container.add(body)
      y += body.height + 26
    }

    return container
  }

  private toggleHelp(): void {
    if (this.destroyed) return
    if (this.helpOpen) {
      this.closeHelp()
      return
    }
    this.openHelp()
  }

  private openHelp(): void {
    if (this.destroyed || this.helpOpen) return
    this.helpOpen = true
    this.pressDie = null
    this.dragging = false
    this.dragGhost?.destroy()
    this.dragGhost = null
    this.helpContainer.setVisible(true)
    this.layer.bringToTop(this.helpContainer)
    // Disable/rebuild the controls underneath so only the modal receives input.
    this.refresh()
  }

  private closeHelp(): void {
    if (this.destroyed || !this.helpOpen) return
    this.helpOpen = false
    this.helpContainer.setVisible(false)
    // Restore the same placement/turn state with controls interactive again.
    this.refresh()
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.helpOpen || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    this.closeHelp()
  }

  private onWheel = (
    _pointer: Phaser.Input.Pointer,
    _over: Phaser.GameObjects.GameObject[],
    _dx: number,
    dy: number,
  ): void => {
    if (this.destroyed || this.helpOpen || this.state.phase !== 'planning') return
    if (dy !== 0) this.setScroll(this.scroll + dy * 0.4)
  }

  private setScroll(next: number): void {
    const max = this.maxScroll()
    this.scroll = Phaser.Math.Clamp(next, 0, max)
    this.cardsContainer.x = ROW_X - this.scroll
    this.drawScrollbar()
  }

  private drawScrollbar(): void {
    const max = this.maxScroll()
    if (max <= 0) {
      this.scrollTrack.setVisible(false)
      this.scrollThumb.setVisible(false)
      this.scrollZone.setVisible(false)
      this.scrollZone.disableInteractive()
      return
    }
    const total = max + ROW_W
    const thumbW = Math.max(48, (ROW_W * ROW_W) / total)
    const trackY = ROW_Y + ROW_H + SCROLL_H
    this.scrollTrack.setVisible(true)
    this.scrollThumb.setVisible(true)
    this.scrollZone.setVisible(true)
    this.scrollThumb.setVisible(true)
    this.scrollTrack.setOrigin(0.5)
    this.scrollThumb.setOrigin(0, 0.5)
    this.scrollThumb.setPosition(
      ROW_X + (this.scroll / max) * (ROW_W - thumbW),
      trackY,
    )
    this.scrollThumb.setSize(thumbW, SCROLL_H)
    this.scrollThumb.setDisplaySize(thumbW, SCROLL_H)
    if (this.scrollZone.input) this.scrollZone.input.cursor = 'pointer'
  }

  private startScrollDrag(pointer: Phaser.Input.Pointer): void {
    if (this.destroyed || this.helpOpen || this.maxScroll() <= 0) return
    this.dragging = true
    this.dragStartX = pointer.x
    this.dragStartScroll = this.scroll
  }

  private onPointerMove = (pointer: Phaser.Input.Pointer): void => {
    if (this.destroyed || this.helpOpen) return
    if (this.dragging) {
      const max = this.maxScroll()
      const thumbW = Math.max(48, (ROW_W * ROW_W) / (max + ROW_W))
      const usable = Math.max(1, ROW_W - thumbW)
      this.setScroll(
        this.dragStartScroll + ((pointer.x - this.dragStartX) / usable) * max,
      )
      return
    }
    if (this.pressDie) {
      if (!this.pressDie.moved) {
        const distance = Math.hypot(
          pointer.x - this.pressDie.x,
          pointer.y - this.pressDie.y,
        )
        if (distance > 6) {
          this.pressDie.moved = true
          this.createDragGhost(pointer, this.pressDie.index)
        }
      }
      if (this.dragGhost) {
        this.dragGhost.setPosition(pointer.x, pointer.y)
      }
    }
  }

  private createDragGhost(pointer: Phaser.Input.Pointer, index: number): void {
    this.dragGhost?.destroy()
    const ghost = this.scene.add.container(pointer.x, pointer.y)
    const g = this.scene.add.graphics()
    const color = this.dieColor(index)
    g.fillStyle(L.color.surface, 0.95)
    g.fillRoundedRect(-DIE_SIZE / 2, -DIE_SIZE / 2, DIE_SIZE, DIE_SIZE, 12)
    g.lineStyle(3, color, 1)
    g.strokeRoundedRect(-DIE_SIZE / 2, -DIE_SIZE / 2, DIE_SIZE, DIE_SIZE, 12)
    ghost.add(g)
    ghost.add(
      this.scene.add
        .text(0, 0, String(this.state.playerDice[index] ?? '?'), {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: '#f4efe8',
        })
        .setOrigin(0.5),
    )
    ghost.setDepth(50)
    this.layer.add(ghost)
    this.layer.bringToTop(ghost)
    this.dragGhost = ghost
  }

  private onPointerUp = (pointer: Phaser.Input.Pointer): void => {
    if (this.destroyed || this.helpOpen) return
    if (this.dragging) {
      this.dragging = false
    }
    if (!this.pressDie) return
    const press = this.pressDie
    this.pressDie = null
    this.dragGhost?.destroy()
    this.dragGhost = null
    if (press.moved) {
      this.dropDie(press.index, pointer)
    } else {
      this.handleDieClick(press.index)
    }
  }

  private handleDieClick(index: number): void {
    if (this.helpOpen || this.busy || this.state.phase !== 'planning') return
    const placement = this.state.playerPlacement[index]
    if (placement && (placement === 'peek' || placement === 'reroll')) return
    if (this.selectedDie === index) {
      this.selectedDie = null
      if (placement) {
        this.applyDieMove(index, null)
        return
      }
      this.refresh()
      return
    }
    this.selectedDie = index
    this.refresh()
  }

  private handleTrayClick(): void {
    if (this.helpOpen || this.busy || this.state.phase !== 'planning') return
    if (this.selectedDie === null) return
    const placement = this.state.playerPlacement[this.selectedDie]
    if (!placement || placement === 'peek' || placement === 'reroll') return
    this.applyDieMove(this.selectedDie, null)
  }

  private handleCardClick(action: DiceActionId): void {
    if (this.helpOpen || this.busy || this.state.phase !== 'planning') return
    if (this.selectedDie === null) return
    const index = this.selectedDie
    const current = this.state.playerPlacement[index]
    if (current && (current === 'peek' || current === 'reroll')) return
    this.applyDieMove(index, action)
  }

  private applyDieMove(index: number, action: DiceActionId | null): void {
    const changed = setDie(this.state, index, action)
    if (!changed) {
      if (action === null) this.selectedDie = null
      this.refresh()
      return
    }
    this.selectedDie = null
    this.options.onChange()
    this.refresh()
  }

  private dropDie(index: number, pointer: Phaser.Input.Pointer): void {
    if (this.helpOpen || this.busy || this.state.phase !== 'planning') return
    const current = this.state.playerPlacement[index]
    if (current && (current === 'peek' || current === 'reroll')) return
    const inTray =
      pointer.x >= TRAY_RECT.x &&
      pointer.x <= TRAY_RECT.x + TRAY_RECT.w &&
      pointer.y >= TRAY_RECT.y &&
      pointer.y <= TRAY_RECT.y + TRAY_RECT.h
    if (inTray) {
      this.selectedDie = null
      this.applyDieMove(index, null)
      return
    }
    if (
      pointer.x >= ROW_X &&
      pointer.x <= ROW_X + ROW_W &&
      pointer.y >= ROW_Y &&
      pointer.y <= ROW_Y + ROW_H
    ) {
      const localX = pointer.x - ROW_X + this.scroll
      const cardIndex = Math.floor(localX / CARD_STEP)
      const withinCard = localX - cardIndex * CARD_STEP <= CARD_W
      const action = DICE_ACTIONS[cardIndex]
      if (action && withinCard) {
        this.selectedDie = null
        this.applyDieMove(index, action)
        return
      }
    }
    this.refresh()
  }

  private dieColor(index: number): number {
    const action = this.state.playerPlacement[index]
    if (action) return ACTION_COLOR[action]
    return L.color.gold
  }

  setSpeed(speed: number): void {
    this.speed = speed
    this.speedButton.setLabel(t('map.speedLabel', { speed }))
  }

  setSubtitle(text: string): void {
    this.subtitleText?.setText(text)
  }

  setBusy(busy: boolean): void {
    this.busy = busy
    this.refresh()
  }

  clearSelection(): void {
    this.selectedDie = null
  }

  refresh(opts: DiceDuelRefreshOptions = {}): void {
    if (this.destroyed) return
    this.options.layer.bringToTop(this.floaterContainer)
    this.refreshIntent(opts)
    this.refreshControl()
    this.refreshArena()
    this.refreshCards(opts)
    this.drawScrollbar()
    this.setScroll(this.scroll)

    const active: Side | null =
      opts.active ?? (this.state.phase === 'planning' ? 'player' : null)
    for (const side of ['player', 'enemy'] as const) {
      const on = active === side && this.state.winner === null
      this.turnFrames[side].setFillStyle(L.color.gold, on ? 0.08 : 0)
      this.turnFrames[side].setStrokeStyle(4, L.color.gold, on ? 0.9 : 0)
    }
    if (this.dragGhost) this.layer.bringToTop(this.dragGhost)
    if (this.helpOpen) this.layer.bringToTop(this.helpContainer)
  }

  private refreshIntent(_opts: DiceDuelRefreshOptions): void {
    this.intentContainer.removeAll(true)
    const scene = this.scene
    const state = this.state
    const intent = state.intent
    const exact =
      state.peeked ||
      state.revealed ||
      state.enemyStunned ||
      state.phase !== 'planning' ||
      state.winner !== null
    const left = INTENT_CARD.x + 16
    const centerX = INTENT_CARD.x + INTENT_CARD.w / 2

    this.intentContainer.add(
      scene.add
        .text(left, INTENT_Y.name, this.options.names.enemy, {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )
    const traitNames = state.traits.enemy
      .map((f) => traitName(TRAIT_KEYS[f] ?? f))
      .join(' · ')
    if (traitNames) {
      this.intentContainer.add(
        scene.add
          .text(left, INTENT_Y.trait, traitNames, {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(L.color.dim),
          })
          .setOrigin(0, 0.5),
      )
    }

    // Enemy stamina meter (CBT-06/07): exactly the player meter footprint —
    // same label size, 10 pips, bar height, gap, radius and stroke.
    this.intentContainer.add(
      scene.add
        .text(
          left,
          INTENT_Y.staminaLabel,
          t('dice.enemyStaminaTitle', {
            value: state.enemyStamina,
            max: state.enemyMaxStamina,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.meter.labelSize,
            color: colorToCss(L.color.ink),
          },
        )
        .setOrigin(0, 0.5),
    )
    const enemyStaminaG = scene.add.graphics()
    const enemySegGap = L.meter.pipGap
    const enemySegW =
      (INTENT_CARD.w - 32 - (state.enemyMaxStamina - 1) * enemySegGap) /
      state.enemyMaxStamina
    for (let i = 0; i < state.enemyMaxStamina; i += 1) {
      const filled = i < state.enemyStamina
      const px = left + i * (enemySegW + enemySegGap)
      enemyStaminaG.fillStyle(filled ? L.color.xp : L.color.overlay, 1)
      enemyStaminaG.fillRoundedRect(
        px,
        INTENT_Y.staminaBar,
        enemySegW,
        L.meter.pipH,
        L.meter.radius,
      )
      enemyStaminaG.lineStyle(
        L.meter.strokeWidth,
        filled ? L.color.xp : L.color.line,
        1,
      )
      enemyStaminaG.strokeRoundedRect(
        px,
        INTENT_Y.staminaBar,
        enemySegW,
        L.meter.pipH,
        L.meter.radius,
      )
    }
    this.intentContainer.add(enemyStaminaG)

    this.intentContainer.add(
      scene.add
        .text(left, INTENT_Y.diceLabel, t('dice.enemyDice'), {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.dim),
        })
        .setOrigin(0, 0.5),
    )
    state.enemyDice.forEach((value, index) => {
      const cx =
        centerX +
        (index - (state.enemyDice.length - 1) / 2) * (DIE_SIZE + 14)
      const cy = INTENT_Y.dice
      const placement = state.revealed ? state.enemyPlacement[index] : null
      const color =
        placement === 'fast' || placement === 'power'
          ? L.color.danger
          : placement === 'parry' || placement === 'dodge'
            ? L.color.success
            : placement === 'recovery'
              ? L.color.xp
              : L.color.gold
      const dg = scene.add.graphics()
      dg.fillStyle(L.color.surface, 1)
      dg.fillRoundedRect(
        cx - DIE_SIZE / 2,
        cy - DIE_SIZE / 2,
        DIE_SIZE,
        DIE_SIZE,
        10,
      )
      dg.lineStyle(2.5, color, 1)
      dg.strokeRoundedRect(
        cx - DIE_SIZE / 2,
        cy - DIE_SIZE / 2,
        DIE_SIZE,
        DIE_SIZE,
        10,
      )
      this.intentContainer.add(dg)
      this.intentContainer.add(
        scene.add
          .text(cx, cy, String(value), {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.ink),
          })
          .setOrigin(0.5),
      )
    })

    const split =
      (intent.attack !== null ? 1 : 0) +
        (intent.defense !== null ? 1 : 0) +
        (intent.recovery ? 1 : 0) >
      1
    if (exact) {
      if (!state.enemyStunned) {
        const mark = state.revealed
          ? t('dice.revealedMark')
          : t('dice.peekedMark')
        this.intentContainer.add(
          scene.add
            .text(centerX, INTENT_Y.mark, mark, {
              fontFamily: L.family.sans,
              fontSize: L.font.tiny,
              color: colorToCss(L.color.gold),
              align: 'center',
              wordWrap: { width: INTENT_CARD.w - 32, useAdvancedWrap: true },
            })
            .setOrigin(0.5, 0),
        )
      }
    } else {
      const mark = split
        ? t('dice.intentHiddenHint')
        : t('dice.intentAllInMark')
      this.intentContainer.add(
        scene.add
          .text(centerX, INTENT_Y.mark, mark, {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(split ? L.color.dim : L.color.gold),
            align: 'center',
            wordWrap: { width: INTENT_CARD.w - 32, useAdvancedWrap: true },
          })
          .setOrigin(0.5, 0),
      )
    }

    const power = (
      slot: 'attack' | 'defense' | 'recovery',
      range: [number, number] | null,
    ): string => {
      if (exact) return t('dice.powerExact', { value: enemyPower(state, slot) })
      if (!range) return '—'
      if (range[0] === range[1]) {
        return t('dice.powerExact', { value: range[0] })
      }
      return t('dice.powerRange', { lo: range[0], hi: range[1] })
    }

    if (intent.stunned) {
      this.intentContainer.add(
        scene.add
          .text(centerX, INTENT_Y.attack + 14, t('dice.stunnedLine'), {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.warning),
            align: 'center',
            wordWrap: { width: INTENT_CARD.w - 32, useAdvancedWrap: true },
          })
          .setOrigin(0.5, 0),
      )
    } else {
      const attackText = intent.attack
        ? t('dice.intentAttackLine', {
            name: t(`dice.action.${intent.attack}`),
            power: power('attack', intent.attackRange),
          })
        : t('dice.intentNone', { slot: t('dice.slot.attack') })
      const defenseText = intent.defense
        ? t('dice.intentDefenseLine', {
            name: t(`dice.action.${intent.defense}`),
            power: power('defense', intent.defenseRange),
          })
        : t('dice.intentNone', { slot: t('dice.slot.defense') })
      const recoveryText = intent.recovery
        ? t('dice.intentRecoveryLine', {
            power: power('recovery', intent.recoveryRange),
          })
        : t('dice.intentNone', { slot: t('dice.slot.recovery') })
      this.intentContainer.add(
        scene.add
          .text(centerX, INTENT_Y.attack, attackText, {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(intent.attack ? L.color.danger : L.color.mute),
            align: 'center',
            wordWrap: { width: INTENT_CARD.w - 32, useAdvancedWrap: true },
          })
          .setOrigin(0.5, 0),
      )
      this.intentContainer.add(
        scene.add
          .text(centerX, INTENT_Y.defense, defenseText, {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(intent.defense ? L.color.success : L.color.mute),
            align: 'center',
            wordWrap: { width: INTENT_CARD.w - 32, useAdvancedWrap: true },
          })
          .setOrigin(0.5, 0),
      )
      this.intentContainer.add(
        scene.add
          .text(centerX, INTENT_Y.recovery, recoveryText, {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(intent.recovery ? L.color.success : L.color.mute),
            align: 'center',
            wordWrap: { width: INTENT_CARD.w - 32, useAdvancedWrap: true },
          })
          .setOrigin(0.5, 0),
      )
    }
  }

  private refreshControl(): void {
    this.controlContainer.removeAll(true)
    const scene = this.scene
    const state = this.state
    const interactive =
      !this.busy && state.phase === 'planning' && !this.helpOpen
    const cx = CONTROL_CARD.x
    const w = CONTROL_CARD.w
    const innerX = cx + 16
    const centerX = cx + w / 2

    const trayBg = scene.add.graphics()
    trayBg.fillStyle(L.color.bg, 0.55)
    trayBg.fillRoundedRect(
      TRAY_RECT.x,
      TRAY_RECT.y,
      TRAY_RECT.w,
      TRAY_RECT.h,
      12,
    )
    trayBg.lineStyle(1.5, L.color.line, 1)
    trayBg.strokeRoundedRect(
      TRAY_RECT.x,
      TRAY_RECT.y,
      TRAY_RECT.w,
      TRAY_RECT.h,
      12,
    )
    this.controlContainer.add(trayBg)

    this.controlContainer.add(
      scene.add
        .text(innerX, CONTROL_Y.title, t('dice.controlTitle'), {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0, 0.5),
    )

    this.controlContainer.add(
      scene.add
        .text(
          innerX,
          CONTROL_Y.staminaLabel,
          t('dice.staminaTitle', {
            value: state.stamina,
            max: state.maxStamina,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.meter.labelSize,
            color: colorToCss(L.color.ink),
          },
        )
        .setOrigin(0, 0.5),
    )
    const stG = scene.add.graphics()
    const segGap = L.meter.pipGap
    const segW =
      (w - 32 - (state.maxStamina - 1) * segGap) / state.maxStamina
    for (let i = 0; i < state.maxStamina; i += 1) {
      const filled = i < state.stamina
      const px = innerX + i * (segW + segGap)
      stG.fillStyle(filled ? L.color.xp : L.color.overlay, 1)
      stG.fillRoundedRect(
        px,
        CONTROL_Y.staminaBar,
        segW,
        L.meter.pipH,
        L.meter.radius,
      )
      stG.lineStyle(
        L.meter.strokeWidth,
        filled ? L.color.xp : L.color.line,
        1,
      )
      stG.strokeRoundedRect(
        px,
        CONTROL_Y.staminaBar,
        segW,
        L.meter.pipH,
        L.meter.radius,
      )
    }
    this.controlContainer.add(stG)

    const threshold = balance.dice.breakThreshold
    this.controlContainer.add(
      scene.add
        .text(
          innerX,
          CONTROL_Y.breakLabel,
          t('dice.breakTitle', { value: state.breakMeter, max: threshold }),
          {
            fontFamily: L.family.sans,
            fontSize: L.meter.labelSize,
            color: colorToCss(L.color.ink),
          },
        )
        .setOrigin(0, 0.5),
    )
    const bg = scene.add.graphics()
    const breakGap = L.meter.breakGap
    const breakW = (w - 32 - (threshold - 1) * breakGap) / threshold
    for (let i = 0; i < threshold; i += 1) {
      const filled = i < state.breakMeter
      const px = innerX + i * (breakW + breakGap)
      bg.fillStyle(filled ? L.color.gold : L.color.overlay, 1)
      bg.fillRoundedRect(
        px,
        CONTROL_Y.breakBar,
        breakW,
        L.meter.pipH,
        L.meter.radius,
      )
      bg.lineStyle(
        L.meter.strokeWidth,
        filled ? L.color.gold : L.color.line,
        1,
      )
      bg.strokeRoundedRect(
        px,
        CONTROL_Y.breakBar,
        breakW,
        L.meter.pipH,
        L.meter.radius,
      )
    }
    this.controlContainer.add(bg)

    if (state.doubleNextHit) {
      this.controlContainer.add(
        scene.add
          .text(centerX, CONTROL_Y.doubleHit, t('dice.doubleHitReady'), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0.5),
      )
    }

    this.controlContainer.add(
      scene.add
        .text(innerX, CONTROL_Y.trayTitle, t('dice.trayTitle'), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )

    for (let index = 0; index < state.playerDice.length; index += 1) {
      const dieX = TRAY_SLOT_X[index] ?? 0
      const dieY = TRAY_SLOT_Y
      const placed = state.playerPlacement[index] !== null
      const g = scene.add.graphics()
      g.fillStyle(placed ? L.color.surface2 : L.color.surface, placed ? 0.5 : 1)
      g.fillRoundedRect(
        dieX - DIE_SIZE / 2,
        dieY - DIE_SIZE / 2,
        DIE_SIZE,
        DIE_SIZE,
        12,
      )
      if (placed) {
        g.lineStyle(2, L.color.line, 0.8)
        g.strokeRoundedRect(
          dieX - DIE_SIZE / 2,
          dieY - DIE_SIZE / 2,
          DIE_SIZE,
          DIE_SIZE,
          12,
        )
      } else {
        const color = this.selectedDie === index ? L.color.gold : L.color.xp
        g.lineStyle(this.selectedDie === index ? 3.5 : 2, color, 1)
        g.strokeRoundedRect(
          dieX - DIE_SIZE / 2,
          dieY - DIE_SIZE / 2,
          DIE_SIZE,
          DIE_SIZE,
          12,
        )
      }
      this.controlContainer.add(g)
      if (placed) continue
      this.controlContainer.add(
        scene.add
          .text(dieX, dieY, String(state.playerDice[index] ?? '?'), {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.ink),
          })
          .setOrigin(0.5),
      )
      if (interactive) {
        const zone = scene.add
          .zone(dieX, dieY, DIE_SIZE, DIE_SIZE)
          .setOrigin(0.5)
          .setInteractive()
        zone.input!.cursor = 'grab'
        zone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
          if (this.helpOpen || this.busy || this.state.phase !== 'planning') return
          this.pressDie = { index, x: pointer.x, y: pointer.y, moved: false }
        })
        this.controlContainer.add(zone)
      }
    }

    const hint = canConfirm(state) ? t('dice.hintReady') : t('dice.hintPlace')
    this.controlContainer.add(
      scene.add
        .text(centerX, CONTROL_Y.hint, hint, {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(canConfirm(state) ? L.color.success : L.color.dim),
          align: 'center',
          wordWrap: { width: w - 36, useAdvancedWrap: true },
        })
        .setOrigin(0.5),
    )

    this.confirm.setEnabled(interactive && canConfirm(state))
  }

  private refreshArena(): void {
    this.arenaContainer.removeAll(true)
    const scene = this.scene
    const state = this.state
    const cx = VIEW.W / 2

    this.arenaContainer.add(
      scene.add
        .text(cx, 242, t('dice.round', { round: state.round }), {
          fontFamily: L.family.serif,
          fontSize: L.font.title,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0.5),
    )
    this.arenaContainer.add(
      scene.add
        .text(cx, 326, 'VS', {
          fontFamily: L.family.serif,
          fontSize: '58px',
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0.5)
        .setAlpha(0.92),
    )

    const initiative = state.initiative
    const tie =
      initiative.tieBreak === 'coinFlip' ? ` · ${t('dice.tieCoin')}` : ''
    this.arenaContainer.add(
      scene.add
        .text(
          cx,
          404,
          t('dice.initiative', {
            first: this.options.names[initiative.first],
            playerSpeed: initiative.playerSpeed,
            enemySpeed: initiative.enemySpeed,
            tie,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.ink),
            align: 'center',
            wordWrap: { width: 430, useAdvancedWrap: true },
          },
        )
        .setOrigin(0.5, 0),
    )

    if (state.phase !== 'planning') {
      const title = state.winner
        ? t('dice.turnFinished')
        : t('dice.turnResolving')
      this.arenaContainer.add(
        scene.add
          .text(cx, 476, title, {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.ink),
          })
          .setOrigin(0.5),
      )
    } else if (this.selectedDie !== null) {
      const action = state.playerPlacement[this.selectedDie]
      const status = action
        ? t('dice.selectedPlaced', {
            value: state.playerDice[this.selectedDie] ?? '?',
            action: t(`dice.action.${action}`),
          })
        : t('dice.selectedDie', {
            value: state.playerDice[this.selectedDie] ?? '?',
          })
      this.arenaContainer.add(
        scene.add
          .text(cx, 476, status, {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.gold),
            align: 'center',
            wordWrap: { width: 430, useAdvancedWrap: true },
          })
          .setOrigin(0.5),
      )
      this.arenaContainer.add(
        scene.add
          .text(cx, 508, t('dice.clickCardHint'), {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.ink),
            align: 'center',
            wordWrap: { width: 430, useAdvancedWrap: true },
          })
          .setOrigin(0.5, 0),
      )
    } else {
      this.arenaContainer.add(
        scene.add
          .text(cx, 492, t('dice.dragHint'), {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.ink),
            align: 'center',
            wordWrap: { width: 430, useAdvancedWrap: true },
          })
          .setOrigin(0.5),
      )
    }
  }

  private refreshCards(opts: DiceDuelRefreshOptions): void {
    this.playerCard.refresh(this.options.playerVm(opts.hp?.player))
    this.enemyCard.refresh(this.options.enemyVm(opts.hp?.enemy))

    this.cardsContainer.removeAll(true)
    const scene = this.scene
    const state = this.state
    const interactive =
      !this.busy && state.phase === 'planning' && !this.helpOpen

    DICE_ACTIONS.forEach((action, index) => {
      const x = index * CARD_STEP
      const slot = ACTION_SLOT[action]
      const color = ACTION_COLOR[action]
      const placed = actionDice(state, 'player', action)
      const hasDice = placed.length > 0
      const abilityDisabled =
        action === 'ability' && !abilityAvailable(state)
      const staminaDisabled =
        state.phase === 'planning' &&
        !actionAffordable(state, action, this.selectedDie)
      const disabled = abilityDisabled || staminaDisabled
      const correctCounter =
        (action === 'parry' || action === 'dodge') &&
        state.intent.attack !== null &&
        counters(action, state.intent.attack)
      const g = scene.add.graphics()
      if (disabled) {
        g.fillStyle(L.color.surface, 1)
        g.fillRoundedRect(x, 0, CARD_W, CARD_H, 14)
        g.fillStyle(L.color.mute, 0.1)
        g.fillRoundedRect(x + 6, 6, CARD_W - 12, 62, 10)
        g.lineStyle(2, L.color.mute, 0.85)
        g.strokeRoundedRect(x, 0, CARD_W, CARD_H, 14)
      } else {
        g.fillStyle(L.color.surface2, 1)
        g.fillRoundedRect(x, 0, CARD_W, CARD_H, 14)
        g.fillStyle(correctCounter ? L.color.success : color, correctCounter ? 0.18 : 0.12)
        g.fillRoundedRect(x + 6, 6, CARD_W - 12, 62, 10)
        const borderColor = correctCounter
          ? L.color.success
          : hasDice
            ? L.color.gold
            : color
        g.lineStyle(
          correctCounter || hasDice ? 3 : 2,
          borderColor,
          correctCounter || hasDice ? 1 : 0.75,
        )
        g.strokeRoundedRect(x, 0, CARD_W, CARD_H, 14)
      }
      this.cardsContainer.add(g)

      const titleColor = disabled
        ? L.color.mute
        : correctCounter
          ? L.color.success
          : L.color.ink
      const title = scene.add
        .text(x + CARD_W / 2, CARD_TITLE_Y, t(`dice.action.${action}`), {
          fontFamily: L.family.serif,
          fontSize: CARD_TITLE_FONT,
          color: colorToCss(titleColor),
        })
        .setOrigin(0.5)
      this.cardsContainer.add(title)

      const slotLabel = scene.add
        .text(x + 12, CARD_META_Y, t(`dice.slotLabel.${slot}`), {
          fontFamily: L.family.sans,
          fontSize: CARD_SLOT_FONT,
          color: colorToCss(disabled ? L.color.mute : color),
        })
        .setOrigin(0, 0.5)
      this.cardsContainer.add(slotLabel)

      const cost = balance.dice.cost[action]
      const costText =
        cost > 0 ? t('dice.cost', { cost }) : t('dice.costFree')
      const costLabel = scene.add
        .text(x + CARD_W - 12, CARD_META_Y, costText, {
          fontFamily: L.family.sans,
          fontSize: CARD_SLOT_FONT,
          color: colorToCss(
            disabled ? L.color.mute : cost > 0 ? L.color.xp : L.color.dim,
          ),
        })
        .setOrigin(1, 0.5)
      this.cardsContainer.add(costLabel)

      const desc = scene.add
        .text(x + CARD_W / 2, CARD_DESC_Y, t(`dice.desc.${action}`), {
          fontFamily: L.family.sans,
          fontSize: CARD_DESC_FONT,
          color: colorToCss(disabled ? L.color.mute : L.color.ink),
          align: 'center',
          lineSpacing: 1,
          wordWrap: { width: CARD_W - 24, useAdvancedWrap: true },
        })
        .setOrigin(0.5, 0)
      this.cardsContainer.add(desc)

      const preview = this.previewText(action)
      const previewY = Math.max(CARD_PREVIEW_Y, CARD_DESC_Y + desc.height + 8)
      const previewText = scene.add
        .text(x + CARD_W / 2, previewY, preview.text, {
          fontFamily: L.family.sans,
          fontSize: CARD_PREVIEW_FONT,
          color: colorToCss(preview.color),
          align: 'center',
          lineSpacing: 2,
          wordWrap: { width: CARD_W - 20, useAdvancedWrap: true },
        })
        .setOrigin(0.5, 0)
      this.cardsContainer.add(previewText)

      if (interactive) {
        const zone = scene.add
          .zone(x + CARD_W / 2, CARD_H / 2, CARD_W, CARD_H)
          .setOrigin(0.5)
          .setInteractive()
        zone.input!.cursor = disabled
          ? 'not-allowed'
          : this.selectedDie !== null
            ? 'pointer'
            : 'default'
        zone.on('pointerdown', () => this.handleCardClick(action))
        this.cardsContainer.add(zone)
      }

      // Placed dice sit at the bottom of the card; each is a draggable chip
      // unless it was sacrificed to a focus action.
      const count = placed.length
      const chipGap = 6
      const rowW = count > 0 ? count * MINI_DIE + (count - 1) * chipGap : 0
      const startX = x + (CARD_W - rowW) / 2
      const chipY = CARD_CHIP_Y
      const indices = state.playerPlacement
        .map((entry, dieIndex) => ({ entry, dieIndex }))
        .filter((item) => item.entry === action)
        .map((item) => item.dieIndex)
      indices.forEach((dieIndex, position) => {
        const cx = startX + MINI_DIE / 2 + position * (MINI_DIE + chipGap)
        const chip = scene.add.container(cx, chipY)
        const cg = scene.add.graphics()
        const focus = action === 'peek' || action === 'reroll'
        cg.fillStyle(L.color.bg, 1)
        cg.fillRoundedRect(-MINI_DIE / 2, -MINI_DIE / 2, MINI_DIE, MINI_DIE, 7)
        cg.lineStyle(2, focus ? L.color.warning : color, 1)
        cg.strokeRoundedRect(-MINI_DIE / 2, -MINI_DIE / 2, MINI_DIE, MINI_DIE, 7)
        chip.add(cg)
        chip.add(
          scene.add
            .text(0, 0, String(state.playerDice[dieIndex] ?? '?'), {
              fontFamily: L.family.serif,
              fontSize: L.font.body,
              color: colorToCss(L.color.ink),
            })
            .setOrigin(0.5),
        )
        if (focus) {
          // Padlock: shackle arc + body.
          const lg = scene.add.graphics()
          lg.lineStyle(2, L.color.warning, 1)
          lg.beginPath()
          lg.arc(10, -10, 4, Math.PI, 0)
          lg.strokePath()
          lg.fillStyle(L.color.warning, 1)
          lg.fillRoundedRect(5.5, -10, 9, 7, 2)
          chip.add(lg)
        } else {
          chip.add(
            scene.add
              .text(11, 9, '↔', {
                fontFamily: L.family.sans,
                fontSize: '11px',
                color: colorToCss(L.color.xp),
              })
              .setOrigin(0.5),
          )
          if (interactive) {
            const zone = scene.add
              .zone(0, 0, MINI_DIE, MINI_DIE)
              .setOrigin(0.5)
              .setInteractive()
            zone.input!.cursor = 'grab'
            zone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
              if (this.helpOpen || this.busy || this.state.phase !== 'planning') return
              this.pressDie = {
                index: dieIndex,
                x: pointer.x,
                y: pointer.y,
                moved: false,
              }
            })
            chip.add(zone)
          }
        }
        this.cardsContainer.add(chip)
      })
    })
  }

  private previewText(action: DiceActionId): { text: string; color: number } {
    const state = this.state
    const sum = actionDice(state, 'player', action).reduce((a, b) => a + b, 0)
    const cost = balance.dice.cost[action]
    // Tournament trait-off is the primary reason the ability card is greyed.
    if (action === 'ability' && !abilityAvailable(state)) {
      return {
        text: t(
          state.traitsDisabled
            ? 'dice.preview.abilityTournament'
            : 'dice.preview.abilityBanner',
        ),
        color: L.color.mute,
      }
    }
    if (
      state.phase === 'planning' &&
      cost > 0 &&
      !actionAffordable(state, action, this.selectedDie)
    ) {
      return {
        text: t('dice.preview.lowStamina', { cost }),
        color: L.color.mute,
      }
    }
    if (action === 'fast' || action === 'power') {
      if (sum <= 0) {
        return { text: t('dice.preview.noDice'), color: L.color.dim }
      }
      const preview = previewAttack(state, action)
      if (preview.countered) {
        return { text: t('dice.preview.blocked'), color: L.color.danger }
      }
      return {
        text: t('dice.preview.pass', { min: preview.min, max: preview.max }),
        color: L.color.success,
      }
    }
    if (action === 'parry' || action === 'dodge') {
      const preview = previewDefense(state, action)
      if (!preview.correct) {
        return { text: t('dice.preview.wrongCounter'), color: L.color.dim }
      }
      if (preview.blocked) {
        return {
          text: t('dice.preview.fullBlock'),
          color: L.color.success,
        }
      }
      const amount =
        preview.netMin === preview.netMax
          ? String(preview.netMin)
          : `${preview.netMin}–${preview.netMax}`
      return {
        text: t('dice.preview.partial', { amount }),
        color: L.color.warning,
      }
    }
    if (action === 'recovery') {
      const count = actionDice(state, 'player', 'recovery').length
      const gain = balance.dice.recoveryGain[count - 1] ?? 0
      return gain > 0
        ? { text: t('dice.preview.recovery', { gain }), color: L.color.xp }
        : { text: t('dice.preview.empty'), color: L.color.dim }
    }
    if (action === 'ability') {
      const name = traitName(TRAIT_KEYS[state.player.faction] ?? state.player.faction)
      return {
        text: t('dice.preview.ability', { name }),
        color: L.color.gold,
      }
    }
    if (action === 'peek') {
      if (state.peeked) {
        return { text: t('dice.preview.peeked'), color: L.color.gold }
      }
      if (state.focusUsed !== null) {
        return { text: t('dice.preview.focusBusy'), color: L.color.dim }
      }
      return { text: t('dice.preview.peek'), color: L.color.gold }
    }
    if (state.focusUsed === 'reroll') {
      return { text: t('dice.preview.rerolled'), color: L.color.gold }
    }
    if (state.focusUsed !== null) {
      return { text: t('dice.preview.focusBusy'), color: L.color.dim }
    }
    return { text: t('dice.preview.reroll'), color: L.color.gold }
  }

  spawnFloater(side: Side, text: string, color: number, offsetY = 0): void {
    if (this.destroyed) return
    const baseX =
      side === 'player'
        ? PLAYER_CARD.x + (L.cardW * PLAYER_CARD.scale) / 2
        : ENEMY_CARD.x + (L.cardW * ENEMY_CARD.scale) / 2
    const baseY = PLAYER_CARD.y + 150 + offsetY
    const label = this.scene.add
      .text(baseX, baseY, text, {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(color),
        stroke: '#05030a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
    this.floaterContainer.add(label)
    const tween = this.scene.tweens.add({
      targets: label,
      y: baseY - 58,
      alpha: { from: 1, to: 0 },
      duration: 760,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        const entry = [...this.floats].find((item) => item.text === label)
        if (entry) this.floats.delete(entry)
        if (!this.destroyed) label.destroy()
      },
    })
    this.floats.add({ text: label, tween })
  }

  spawnBanner(text: string, color: number = L.color.gold): void {
    if (this.destroyed) return
    const label = this.scene.add
      .text(VIEW.W / 2, 320, text, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(color),
        stroke: '#05030a',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
    this.floaterContainer.add(label)
    const tween = this.scene.tweens.add({
      targets: label,
      y: 292,
      alpha: { from: 1, to: 0 },
      duration: 900,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        const entry = [...this.floats].find((item) => item.text === label)
        if (entry) this.floats.delete(entry)
        if (!this.destroyed) label.destroy()
      },
    })
    this.floats.add({ text: label, tween })
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.helpOpen = false
    this.scene.input.off('wheel', this.onWheel)
    this.scene.input.off('pointermove', this.onPointerMove)
    this.scene.input.off('pointerup', this.onPointerUp)
    this.scene.input.off('pointerupoutside', this.onPointerUp)
    this.scene.input.keyboard?.off('keydown', this.onKeyDown)
    for (const entry of this.floats) {
      entry.tween.stop()
      if (!this.destroyed) entry.text.destroy()
    }
    this.floats.clear()
    this.dragGhost?.destroy()
    this.dragGhost = null
  }
}
