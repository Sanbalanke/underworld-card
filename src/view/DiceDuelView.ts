import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import type { Side } from '../engine/combat.ts'
import {
  ACTION_SLOT,
  DICE_ACTIONS,
  actionDice,
  canConfirm,
  enemyPower,
  previewAttack,
  previewRiposte,
  setDie,
  type DiceActionId,
  type DiceCombatState,
} from '../engine/diceCombat.ts'
import { t, traitName } from '../i18n.ts'
import { CardView, type CardVM } from './CardView.ts'
import { L, VIEW } from './layout.ts'
import { colorToCss, type SideNames } from './presentation.ts'
import { addOutlineButton } from './uiButton.ts'

const CARD_W = 224
const CARD_H = 252
const CARD_GAP = 14
const CARD_STEP = CARD_W + CARD_GAP
const ROW_X = 60
const ROW_Y = 720
const ROW_W = 1800
const ROW_H = 258
const SCROLL_H = 10
const DIE_SIZE = 58
const MINI_DIE = 34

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

const PLAYER_CARD = { x: 44, y: 248, scale: 0.8 }
const ENEMY_CARD = { x: 1636, y: 248, scale: 0.8 }
const TRAY_RECT = { x: 620, y: 574, w: 970, h: 140 }
const TRAY_SLOT_X = [694, 774, 854]
const TRAY_SLOT_Y = 646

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
  private readonly statusContainer: Phaser.GameObjects.Container
  private readonly centerContainer: Phaser.GameObjects.Container
  private readonly trayContainer: Phaser.GameObjects.Container
  private readonly floaterContainer: Phaser.GameObjects.Container
  private readonly playerCard: CardView
  private readonly enemyCard: CardView
  private readonly scrollTrack: Phaser.GameObjects.Rectangle
  private readonly scrollThumb: Phaser.GameObjects.Rectangle
  private readonly scrollZone: Phaser.GameObjects.Zone
  private readonly confirm: ReturnType<typeof addOutlineButton>
  private readonly speedButton: ReturnType<typeof addOutlineButton>
  private readonly floats = new Set<FloatEntry>()

  private speed: number
  private scroll = 0
  private selectedDie: number | null = null
  private busy = false
  private destroyed = false
  private dragging = false
  private dragStartX = 0
  private dragStartScroll = 0
  private pressDie: { index: number; x: number; y: number; moved: boolean } | null = null
  private dragGhost: Phaser.GameObjects.Container | null = null
  private readonly dieHits: Phaser.GameObjects.Zone[] = []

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
          options.nodeType === 'boss'
            ? t('map.bossTitle', { column: options.column })
            : t('map.duelTitle', { column: options.column }),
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

    const initiative = this.state.initiative
    const tie = initiative.tieBreak === 'coinFlip' ? ` · ${t('dice.tieCoin')}` : ''
    this.layer.add(
      scene.add
        .text(
          VIEW.W / 2,
          88,
          t('dice.initiative', {
            first: options.names[initiative.first],
            playerSpeed: initiative.playerSpeed,
            enemySpeed: initiative.enemySpeed,
            tie,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.gold),
          },
        )
        .setOrigin(0.5),
    )

    this.speedButton = addOutlineButton(scene, {
      x: 1698,
      y: 48,
      width: 150,
      height: 44,
      label: t('map.speedLabel', { speed: this.speed }),
      parent: this.layer,
      pressSound: false,
      onClick: () => options.onToggleSpeed(),
    })

    // Enemy intent panel across the top.
    this.layer.add(
      scene.add
        .rectangle(VIEW.W / 2, 168, 1760, 116, L.color.surface2)
        .setStrokeStyle(2, L.color.line),
    )
    this.intentContainer = scene.add.container(0, 0)
    this.layer.add(this.intentContainer)

    // Player card, enemy card and their status areas.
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
      PLAYER_CARD.scale,
    )
    this.layer.add(this.playerCard)
    this.layer.add(this.enemyCard)

    this.statusContainer = scene.add.container(0, 0)
    this.centerContainer = scene.add.container(0, 0)
    this.trayContainer = scene.add.container(0, 0)
    this.layer.add(scene.add.rectangle(450, 404, 284, 316, L.color.surface2).setStrokeStyle(2, L.color.line))
    this.layer.add(scene.add.rectangle(922, 404, 620, 316, L.color.surface2).setStrokeStyle(2, L.color.line))
    this.layer.add(this.statusContainer)
    this.layer.add(this.centerContainer)
    this.layer.add(
      scene.add
        .rectangle(
          TRAY_RECT.x + TRAY_RECT.w / 2,
          TRAY_RECT.y + TRAY_RECT.h / 2,
          TRAY_RECT.w,
          TRAY_RECT.h,
          L.color.surface2,
        )
        .setStrokeStyle(2, L.color.line),
    )
    this.layer.add(this.trayContainer)

    const trayZone = scene.add
      .zone(
        TRAY_RECT.x + TRAY_RECT.w / 2,
        TRAY_RECT.y + TRAY_RECT.h / 2,
        TRAY_RECT.w,
        TRAY_RECT.h,
      )
      .setOrigin(0.5)
    trayZone.setInteractive()
    trayZone.on('pointerdown', () => this.handleTrayClick())
    this.layer.add(trayZone)
    this.layer.bringToTop(this.trayContainer)

    this.confirm = addOutlineButton(scene, {
      x: 1436,
      y: TRAY_SLOT_Y,
      width: 270,
      height: 54,
      label: t('dice.confirm'),
      primary: true,
      enabled: false,
      disabledCursor: 'not-allowed',
      pressSound: true,
      parent: this.layer,
      onClick: () => {
        if (this.busy || !canConfirm(this.state)) return
        this.options.onConfirm()
      },
    })

    // Highlight frames for turn indication.
    this.turnFrames = {
      player: scene.add
        .rectangle(
          PLAYER_CARD.x + (L.cardW * PLAYER_CARD.scale) / 2,
          PLAYER_CARD.y + (L.cardH * PLAYER_CARD.scale) / 2,
          L.cardW * PLAYER_CARD.scale + 16,
          L.cardH * PLAYER_CARD.scale + 16,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0),
      enemy: scene.add
        .rectangle(
          ENEMY_CARD.x + (L.cardW * PLAYER_CARD.scale) / 2,
          ENEMY_CARD.y + (L.cardH * PLAYER_CARD.scale) / 2,
          L.cardW * PLAYER_CARD.scale + 16,
          L.cardH * PLAYER_CARD.scale + 16,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0),
    }
    this.layer.add(this.turnFrames.player)
    this.layer.add(this.turnFrames.enemy)

    // Action card row with horizontal scrolling. Phaser 4 renders
    // GeometryMask only with the Canvas renderer, so the WebGL viewport clip
    // uses the shared filter-mask helper (it works in screen space, which is
    // exactly what the moving cardsContainer needs).
    const maskY = ROW_Y + 4
    this.cardsContainer = scene.add.container(ROW_X, ROW_Y)
    Phaser.Actions.AddMaskShape(this.cardsContainer, {
      shape: 'rectangle',
      region: new Phaser.Geom.Rectangle(ROW_X, maskY, ROW_W, ROW_H - 8),
    })
    this.layer.add(this.cardsContainer)

    this.scrollTrack = scene.add
      .rectangle(ROW_X + ROW_W / 2, ROW_Y + ROW_H + SCROLL_H, ROW_W, SCROLL_H, L.scroll.track)
      .setOrigin(0.5)
    this.scrollThumb = scene.add
      .rectangle(ROW_X, ROW_Y + ROW_H + SCROLL_H, ROW_W, SCROLL_H, L.scroll.thumb)
      .setOrigin(0, 0.5)
    this.scrollZone = scene.add
      .zone(ROW_X + ROW_W / 2, ROW_Y + ROW_H + SCROLL_H, ROW_W, SCROLL_H + 14)
      .setOrigin(0.5)
    this.scrollZone.setInteractive()
    this.scrollZone.input!.cursor = 'pointer'
    this.layer.add(this.cardsContainer)
    this.layer.add(this.scrollTrack)
    this.layer.add(this.scrollThumb)
    this.layer.add(this.scrollZone)

    // Keep the scroll bar above the cards; order is fixed in refresh.
    this.layer.bringToTop(this.scrollTrack)
    this.layer.bringToTop(this.scrollThumb)
    this.layer.bringToTop(this.scrollZone)

    this.floaterContainer = scene.add.container(0, 0)
    this.layer.add(this.floaterContainer)

    this.scrollZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.startScrollDrag(pointer))
    scene.input.on('wheel', this.onWheel)
    scene.input.on('pointermove', this.onPointerMove)
    scene.input.on('pointerup', this.onPointerUp)
    scene.input.on('pointerupoutside', this.onPointerUp)

    // Give the stage a first render before announcing the screen.
    this.refresh()
  }

  private turnFrames!: Record<Side, Phaser.GameObjects.Rectangle>

  private maxScroll(): number {
    const total = DICE_ACTIONS.length * CARD_STEP - CARD_GAP
    return Math.max(0, total - ROW_W)
  }

  private onWheel = (
    _pointer: Phaser.Input.Pointer,
    _over: Phaser.GameObjects.GameObject[],
    _dx: number,
    dy: number,
  ): void => {
    if (this.destroyed || this.state.phase !== 'planning') return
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
      this.scrollThumb.setVisible(false)
      this.scrollZone.disableInteractive()
      return
    }
    const total = max + ROW_W
    const thumbW = Math.max(48, (ROW_W * ROW_W) / total)
    const trackY = ROW_Y + ROW_H + SCROLL_H
    this.scrollThumb.setVisible(true)
    this.scrollTrack.setOrigin(0.5)
    this.scrollThumb.setOrigin(0, 0.5)
    this.scrollThumb.setPosition(ROW_X + (this.scroll / max) * (ROW_W - thumbW), trackY)
    this.scrollThumb.setSize(thumbW, SCROLL_H)
    this.scrollThumb.setDisplaySize(thumbW, SCROLL_H)
    if (this.scrollZone.input) this.scrollZone.input.cursor = 'pointer'
  }

  private startScrollDrag(pointer: Phaser.Input.Pointer): void {
    if (this.destroyed || this.maxScroll() <= 0) return
    this.dragging = true
    this.dragStartX = pointer.x
    this.dragStartScroll = this.scroll
  }

  private onPointerMove = (pointer: Phaser.Input.Pointer): void => {
    if (this.destroyed) return
    if (this.dragging) {
      const max = this.maxScroll()
      const thumbW = Math.max(48, (ROW_W * ROW_W) / (max + ROW_W))
      const usable = Math.max(1, ROW_W - thumbW)
      this.setScroll(this.dragStartScroll + ((pointer.x - this.dragStartX) / usable) * max)
      return
    }
    if (this.pressDie) {
      if (!this.pressDie.moved) {
        const distance = Math.hypot(pointer.x - this.pressDie.x, pointer.y - this.pressDie.y)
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
    if (this.destroyed) return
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
    if (this.busy || this.state.phase !== 'planning') return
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
    if (this.busy || this.state.phase !== 'planning') return
    if (this.selectedDie === null) return
    const placement = this.state.playerPlacement[this.selectedDie]
    if (!placement || placement === 'peek' || placement === 'reroll') return
    this.applyDieMove(this.selectedDie, null)
  }

  private handleCardClick(action: DiceActionId): void {
    if (this.busy || this.state.phase !== 'planning') return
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
    if (this.busy || this.state.phase !== 'planning') return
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
    this.refreshStatus(opts)
    this.refreshCenter()
    this.refreshTray()
    this.refreshCards(opts)
    this.drawScrollbar()
    this.setScroll(this.scroll)

    const active: Side | null = opts.active ?? (this.state.phase === 'planning' ? 'player' : null)
    for (const side of ['player', 'enemy'] as const) {
      const on = active === side && this.state.winner === null
      this.turnFrames[side].setFillStyle(L.color.gold, on ? 0.08 : 0)
      this.turnFrames[side].setStrokeStyle(4, L.color.gold, on ? 0.9 : 0)
    }
  }

  private refreshIntent(opts: DiceDuelRefreshOptions): void {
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
    const enemyHp = opts.hp?.enemy ?? state.enemy.hp
    const enemyMax = Math.max(state.enemy.maxHp, 1)

    this.intentContainer.add(
      scene.add
        .text(92, 126, this.options.names.enemy, {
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
          .text(92, 150, traitNames, {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(L.color.dim),
          })
          .setOrigin(0, 0.5),
      )
    }
    const barX = 92
    const barW = 360
    const barY = 174
    const g = scene.add.graphics()
    const ratio = Phaser.Math.Clamp(enemyHp / enemyMax, 0, 1)
    g.fillStyle(L.color.overlay, 1)
    g.fillRoundedRect(barX, barY, barW, 18, 6)
    g.fillStyle(ratio > 0.5 ? L.color.success : ratio > 0.25 ? L.color.warning : L.color.danger, 1)
    g.fillRoundedRect(barX, barY, Math.max(0, barW * ratio), 18, 6)
    this.intentContainer.add(g)
    this.intentContainer.add(
      scene.add
        .text(barX + barW + 12, barY + 9, `HP ${Math.max(0, Math.ceil(enemyHp))}/${enemyMax}`, {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )

    this.intentContainer.add(
      scene.add
        .text(590, 124, t('dice.enemyDice'), {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.dim),
        })
        .setOrigin(0, 0.5),
    )
    state.enemyDice.forEach((value, index) => {
      const cx = 602 + index * 58
      const cy = 168
      const placement = state.revealed ? state.enemyPlacement[index] : null
      const color =
        placement === 'fast' || placement === 'power'
          ? L.color.danger
          : placement === 'parry' || placement === 'dodge'
            ? L.color.success
            : L.color.gold
      const dg = scene.add.graphics()
      dg.fillStyle(L.color.surface, 1)
      dg.fillRoundedRect(cx - DIE_SIZE / 2, cy - DIE_SIZE / 2, DIE_SIZE, DIE_SIZE, 10)
      dg.lineStyle(2.5, color, 1)
      dg.strokeRoundedRect(cx - DIE_SIZE / 2, cy - DIE_SIZE / 2, DIE_SIZE, DIE_SIZE, 10)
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
    if (exact && !state.enemyStunned) {
      this.intentContainer.add(
        scene.add
          .text(790, 168, state.revealed ? t('dice.revealedMark') : t('dice.peekedMark'), {
            fontFamily: L.family.sans,
            fontSize: L.font.tiny,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0, 0.5),
      )
    }

    const lineX = 1010
    const power = (slot: 'attack' | 'defense', range: [number, number] | null): string => {
      if (exact) return t('dice.powerExact', { value: enemyPower(state, slot) })
      if (!range) return '—'
      return t('dice.powerRange', { lo: range[0], hi: range[1] })
    }

    if (intent.stunned) {
      this.intentContainer.add(
        scene.add
          .text(lineX, 168, t('dice.stunnedLine'), {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.warning),
          })
          .setOrigin(0, 0.5),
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
      this.intentContainer.add(
        scene.add
          .text(lineX, 142, attackText, {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(intent.attack ? L.color.danger : L.color.mute),
          })
          .setOrigin(0, 0.5),
      )
      this.intentContainer.add(
        scene.add
          .text(lineX, 176, defenseText, {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(intent.defense ? L.color.success : L.color.mute),
          })
          .setOrigin(0, 0.5),
      )
      if (!exact) {
        this.intentContainer.add(
          scene.add
            .text(lineX, 206, t('dice.intentHiddenHint'), {
              fontFamily: L.family.sans,
              fontSize: L.font.tiny,
              color: colorToCss(L.color.dim),
            })
            .setOrigin(0, 0.5),
        )
      }
    }
  }

  private refreshStatus(opts: DiceDuelRefreshOptions): void {
    this.statusContainer.removeAll(true)
    const scene = this.scene
    const state = this.state
    const hp = opts.hp?.player ?? state.player.hp
    const maxHp = Math.max(state.player.maxHp, 1)

    this.statusContainer.add(
      scene.add
        .text(330, 274, this.options.names.player, {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )
    const g = scene.add.graphics()
    const ratio = Phaser.Math.Clamp(hp / maxHp, 0, 1)
    g.fillStyle(L.color.overlay, 1)
    g.fillRoundedRect(330, 298, 240, 18, 6)
    g.fillStyle(ratio > 0.5 ? L.color.success : ratio > 0.25 ? L.color.warning : L.color.danger, 1)
    g.fillRoundedRect(330, 298, Math.max(0, 240 * ratio), 18, 6)
    this.statusContainer.add(g)
    this.statusContainer.add(
      scene.add
        .text(570, 307, `HP ${Math.max(0, Math.ceil(hp))}/${maxHp}`, {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(1, 0.5),
    )

    const traitActive = state.traits.player.includes(state.player.faction)
    const traitLabel = traitActive
      ? t('dice.traitActive', {
          name: traitName(TRAIT_KEYS[state.player.faction] ?? state.player.faction),
        })
      : t('dice.traitInactive')
    this.statusContainer.add(
      scene.add
        .text(330, 342, traitLabel, {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(traitActive ? L.color.gold : L.color.mute),
        })
        .setOrigin(0, 0.5),
    )

    this.statusContainer.add(
      scene.add
        .text(330, 384, t('dice.staminaTitle', { value: state.stamina, max: state.maxStamina }), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )
    const pg = scene.add.graphics()
    for (let i = 0; i < state.maxStamina; i += 1) {
      const filled = i < state.stamina
      const px = 336 + i * 36
      pg.fillStyle(filled ? L.color.xp : L.color.overlay, 1)
      pg.fillRoundedRect(px, 404, 28, 16, 5)
      pg.lineStyle(1.5, filled ? L.color.xp : L.color.line, 1)
      pg.strokeRoundedRect(px, 404, 28, 16, 5)
    }
    this.statusContainer.add(pg)

    const threshold = balance.dice.breakThreshold
    this.statusContainer.add(
      scene.add
        .text(330, 450, t('dice.breakTitle', { value: state.breakMeter, max: threshold }), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )
    const bg = scene.add.graphics()
    for (let i = 0; i < threshold; i += 1) {
      const filled = i < state.breakMeter
      const px = 336 + i * 48
      bg.fillStyle(filled ? L.color.gold : L.color.overlay, 1)
      bg.fillRoundedRect(px, 470, 38, 18, 6)
      bg.lineStyle(1.5, filled ? L.color.gold : L.color.line, 1)
      bg.strokeRoundedRect(px, 470, 38, 18, 6)
    }
    this.statusContainer.add(bg)
    if (state.doubleNextHit) {
      this.statusContainer.add(
        scene.add
          .text(330, 512, t('dice.doubleHitReady'), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0, 0.5),
      )
    }
  }

  private refreshCenter(): void {
    this.centerContainer.removeAll(true)
    const scene = this.scene
    const state = this.state
    const title =
      state.phase === 'planning'
        ? t('dice.turnPlanning')
        : state.winner
          ? t('dice.turnFinished')
          : t('dice.turnResolving')
    this.centerContainer.add(
      scene.add
        .text(640, 282, title, {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )
    this.centerContainer.add(
      scene.add
        .text(1204, 282, t('dice.round', { round: state.round }), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(1, 0.5),
    )
    this.centerContainer.add(
      scene.add
        .text(640, 330, t('dice.counterRule'), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.dim),
          wordWrap: { width: 560 },
        })
        .setOrigin(0, 0),
    )
    this.centerContainer.add(
      scene.add
        .text(640, 390, t('dice.focusRule'), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.dim),
          wordWrap: { width: 560 },
        })
        .setOrigin(0, 0),
    )
    if (this.selectedDie !== null) {
      const action = state.playerPlacement[this.selectedDie]
      const status = action
        ? t('dice.selectedPlaced', {
            value: state.playerDice[this.selectedDie] ?? '?',
            action: t(`dice.action.${action}`),
          })
        : t('dice.selectedDie', { value: state.playerDice[this.selectedDie] ?? '?' })
      this.centerContainer.add(
        scene.add
          .text(640, 474, status, {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0, 0.5),
      )
      this.centerContainer.add(
        scene.add
          .text(640, 506, t('dice.clickCardHint'), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.dim),
          })
          .setOrigin(0, 0.5),
      )
    } else if (state.phase === 'planning') {
      this.centerContainer.add(
        scene.add
          .text(640, 486, t('dice.dragHint'), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.dim),
          })
          .setOrigin(0, 0.5),
      )
    }
  }

  private refreshTray(): void {
    this.trayContainer.removeAll(true)
    this.dieHits.length = 0
    const scene = this.scene
    const state = this.state
    const interactive = !this.busy && state.phase === 'planning'

    this.trayContainer.add(
      scene.add
        .text(642, 592, t('dice.trayTitle'), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0, 0.5),
    )
    const hint = canConfirm(state) ? t('dice.hintReady') : t('dice.hintPlace')
    this.trayContainer.add(
      scene.add
        .text(730, 592, hint, {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(canConfirm(state) ? L.color.success : L.color.dim),
        })
        .setOrigin(0, 0.5),
    )

    for (let index = 0; index < state.playerDice.length; index += 1) {
      const cx = TRAY_SLOT_X[index] ?? 0
      const cy = TRAY_SLOT_Y
      const placed = state.playerPlacement[index] !== null
      const g = scene.add.graphics()
      g.fillStyle(placed ? L.color.surface2 : L.color.surface, placed ? 0.5 : 1)
      g.fillRoundedRect(cx - DIE_SIZE / 2, cy - DIE_SIZE / 2, DIE_SIZE, DIE_SIZE, 12)
      if (placed) {
        g.lineStyle(2, L.color.line, 0.8)
        g.strokeRoundedRect(cx - DIE_SIZE / 2, cy - DIE_SIZE / 2, DIE_SIZE, DIE_SIZE, 12)
      } else {
        const color =
          this.selectedDie === index ? L.color.gold : L.color.xp
        g.lineStyle(this.selectedDie === index ? 3.5 : 2, color, 1)
        g.strokeRoundedRect(cx - DIE_SIZE / 2, cy - DIE_SIZE / 2, DIE_SIZE, DIE_SIZE, 12)
      }
      this.trayContainer.add(g)
      if (placed) continue
      this.trayContainer.add(
        scene.add
          .text(cx, cy, String(state.playerDice[index] ?? '?'), {
            fontFamily: L.family.serif,
            fontSize: L.font.h2,
            color: colorToCss(L.color.ink),
          })
          .setOrigin(0.5),
      )
      if (interactive) {
        const zone = scene.add
          .zone(cx, cy, DIE_SIZE, DIE_SIZE)
          .setOrigin(0.5)
          .setInteractive()
        zone.input!.cursor = 'grab'
        zone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
          if (this.busy || this.state.phase !== 'planning') return
          this.pressDie = { index, x: pointer.x, y: pointer.y, moved: false }
        })
        this.dieHits.push(zone)
        this.trayContainer.add(zone)
      }
    }

    this.confirm.setEnabled(interactive && canConfirm(state))
  }

  private refreshCards(opts: DiceDuelRefreshOptions): void {
    this.playerCard.refresh(this.options.playerVm(opts.hp?.player))
    this.enemyCard.refresh(this.options.enemyVm(opts.hp?.enemy))

    this.cardsContainer.removeAll(true)
    const scene = this.scene
    const state = this.state
    const interactive = !this.busy && state.phase === 'planning'
    const recoveryCount = actionDice(state, 'player', 'recovery').length
    const recoveryGain = balance.dice.recoveryGain[recoveryCount - 1] ?? 0
    const actionsUsed = Array.from(
      new Set(
        state.playerPlacement.filter((a): a is DiceActionId => a !== null),
      ),
    )
    let totalCost = 0
    for (const action of actionsUsed) totalCost += balance.dice.cost[action]
    const staminaWithRecovery = Math.min(state.maxStamina, state.stamina + recoveryGain)
    const shortage = totalCost > staminaWithRecovery

    DICE_ACTIONS.forEach((action, index) => {
      const x = index * CARD_STEP
      const slot = ACTION_SLOT[action]
      const color = ACTION_COLOR[action]
      const placed = actionDice(state, 'player', action)
      const hasDice = placed.length > 0
      const g = scene.add.graphics()
      g.fillStyle(L.color.surface2, 1)
      g.fillRoundedRect(x, 0, CARD_W, CARD_H, 14)
      g.fillStyle(color, 0.12)
      g.fillRoundedRect(x + 6, 6, CARD_W - 12, 54, 10)
      g.lineStyle(hasDice ? 3 : 2, hasDice ? L.color.gold : color, hasDice ? 1 : 0.7)
      g.strokeRoundedRect(x, 0, CARD_W, CARD_H, 14)
      this.cardsContainer.add(g)

      const title = scene.add
        .text(x + CARD_W / 2, 26, t(`dice.action.${action}`), {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.ink),
        })
        .setOrigin(0.5)
      this.cardsContainer.add(title)

      const slotLabel = scene.add
        .text(x + 14, 54, t(`dice.slotLabel.${slot}`), {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(color),
        })
        .setOrigin(0, 0.5)
      this.cardsContainer.add(slotLabel)

      const cost = balance.dice.cost[action]
      const costText = cost > 0 ? t('dice.cost', { cost }) : t('dice.costFree')
      const costLabel = scene.add
        .text(x + CARD_W - 14, 54, costText, {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(cost > 0 ? L.color.xp : L.color.mute),
        })
        .setOrigin(1, 0.5)
      this.cardsContainer.add(costLabel)

      const desc = scene.add
        .text(x + CARD_W / 2, 100, t(`dice.desc.${action}`), {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.dim),
          align: 'center',
          wordWrap: { width: CARD_W - 24, useAdvancedWrap: true },
        })
        .setOrigin(0.5, 0)
      this.cardsContainer.add(desc)

      const preview = this.previewText(action, shortage)
      const previewText = scene.add
        .text(x + CARD_W / 2, 166, preview.text, {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(preview.color),
          align: 'center',
          wordWrap: { width: CARD_W - 20, useAdvancedWrap: true },
        })
        .setOrigin(0.5, 0)
      this.cardsContainer.add(previewText)

      if (interactive) {
        const zone = scene.add
          .zone(x + CARD_W / 2, CARD_H / 2, CARD_W, CARD_H)
          .setOrigin(0.5)
          .setInteractive()
        zone.input!.cursor = this.selectedDie !== null ? 'pointer' : 'default'
        zone.on('pointerdown', () => this.handleCardClick(action))
        this.cardsContainer.add(zone)
      }

      // Placed dice sit at the bottom of the card; each is a draggable chip
      // unless it was sacrificed to a focus action.
      const count = placed.length
      const chipGap = 6
      const rowW = count > 0 ? count * MINI_DIE + (count - 1) * chipGap : 0
      const startX = x + (CARD_W - rowW) / 2
      const chipY = 222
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
              if (this.busy || this.state.phase !== 'planning') return
              this.pressDie = { index: dieIndex, x: pointer.x, y: pointer.y, moved: false }
            })
            chip.add(zone)
          }
        }
        this.cardsContainer.add(chip)
      })
    })
  }

  private previewText(
    action: DiceActionId,
    shortage: boolean,
  ): { text: string; color: number } {
    const state = this.state
    const sum = actionDice(state, 'player', action).reduce((a, b) => a + b, 0)
    if (action === 'fast' || action === 'power') {
      const preview = previewAttack(state, action)
      const penalty = shortage ? balance.dice.attackPenaltyMultiplier : 1
      let text = preview.countered
        ? t('dice.preview.countered')
        : sum > 0
          ? t('dice.preview.pass', {
              min: Math.floor(preview.min * penalty),
              max: Math.floor(preview.max * penalty),
            })
          : t('dice.preview.noDice')
      if (!preview.countered && shortage && sum > 0) {
        text += `\n${t('dice.preview.half')}`
      }
      return { text, color: preview.countered ? L.color.danger : L.color.success }
    }
    if (action === 'parry' || action === 'dodge') {
      const correct =
        state.intent.attack !== null &&
        ((action === 'parry' && state.intent.attack === 'fast') ||
          (action === 'dodge' && state.intent.attack === 'power'))
      const preview = previewRiposte(state, action)
      if (!correct) return { text: t('dice.preview.wrongCounter'), color: L.color.mute }
      if (sum <= 0) return { text: t('dice.preview.riposteEmpty'), color: L.color.success }
      return {
        text: t('dice.preview.riposte', { min: preview.min, max: preview.max }),
        color: L.color.success,
      }
    }
    if (action === 'recovery') {
      const count = actionDice(state, 'player', 'recovery').length
      const gain = balance.dice.recoveryGain[count - 1] ?? 0
      return gain > 0
        ? { text: t('dice.preview.recovery', { gain }), color: L.color.xp }
        : { text: t('dice.preview.empty'), color: L.color.mute }
    }
    if (action === 'ability') {
      const active = state.traits.player.includes(state.player.faction) && !shortage
      const name = traitName(TRAIT_KEYS[state.player.faction] ?? state.player.faction)
      return {
        text: active
          ? t('dice.preview.ability', { name })
          : shortage
            ? t('dice.preview.abilityOff')
            : t('dice.preview.abilityInactive', { name }),
        color: active ? L.color.gold : L.color.mute,
      }
    }
    if (action === 'peek') {
      if (state.peeked) return { text: t('dice.preview.peeked'), color: L.color.gold }
      if (state.focusUsed !== null) return { text: t('dice.preview.focusBusy'), color: L.color.mute }
      return { text: t('dice.preview.peek'), color: L.color.gold }
    }
    if (state.focusUsed === 'reroll') {
      return { text: t('dice.preview.rerolled'), color: L.color.gold }
    }
    if (state.focusUsed !== null) return { text: t('dice.preview.focusBusy'), color: L.color.mute }
    return { text: t('dice.preview.reroll'), color: L.color.gold }
  }

  spawnFloater(side: Side, text: string, color: number, offsetY = 0): void {
    if (this.destroyed) return
    const baseX =
      side === 'player'
        ? PLAYER_CARD.x + (L.cardW * PLAYER_CARD.scale) / 2
        : ENEMY_CARD.x + (L.cardW * PLAYER_CARD.scale) / 2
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
      .text(VIEW.W / 2, 246, text, {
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
      y: 218,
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
    this.scene.input.off('wheel', this.onWheel)
    this.scene.input.off('pointermove', this.onPointerMove)
    this.scene.input.off('pointerup', this.onPointerUp)
    this.scene.input.off('pointerupoutside', this.onPointerUp)
    for (const entry of this.floats) {
      entry.tween.stop()
      if (!this.destroyed) entry.text.destroy()
    }
    this.floats.clear()
    this.dragGhost?.destroy()
    this.dragGhost = null
  }
}
