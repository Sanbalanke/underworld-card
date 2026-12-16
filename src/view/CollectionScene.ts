import Phaser from 'phaser'
import { loadCards } from '../engine/cards.ts'
import { MetaStore, type OwnedCard } from '../engine/meta.ts'
import {
  checkLevelUp,
  levelUp,
  unlockBosses,
  xpProgress,
  type LevelUpCheck,
} from '../engine/progression.ts'
import { bannerFactions } from '../engine/squad.ts'
import type { Card } from '../engine/types.ts'
import { cardName, className, factionName, t } from '../i18n.ts'
import { CardView, drawFactionIcon, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import {
  COLLECTION_CARD_SCALE,
  COLLECTION_PANEL_X,
  buildCollectionRows,
  cardLayerY,
  clampScroll,
  collectionGeometry,
  dragScroll,
  collectionScrollIndicator,
  type CollectionCell,
  type CollectionGeometry,
} from './collectionLayout.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { NAV_RAISED_DEPTH, NAV_START_X, addSceneNav } from './navBar.ts'
import { addGoalTracker } from './goalTracker.ts'
import {
  CLASS_GLYPHS,
  FACTION_COLORS,
  colorToCss,
} from './presentation.ts'
import { SCENES } from './routing.ts'
import { addSceneBackground, preloadSceneBackground } from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { audio } from './audio.ts'
import { beginScene, restartScene } from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

const PANEL_X = COLLECTION_PANEL_X

let focusedId = ''
/** Kept across scene restarts so focusing a card does not jump to the top. */
let scrollY = 0

/**
 * Collection view. Save state and progression are owned by `MetaStore` and
 * `progression.ts`; the scene only lays out cards and forwards decisions.
 * Cards live in a masked, scrollable container; the inspector is a separate
 * fixed container outside that mask.
 */
export class CollectionScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []
  private cardLayer!: Phaser.GameObjects.Container
  private panelLayer!: Phaser.GameObjects.Container
  private geometry!: CollectionGeometry
  private scrollBar!: Phaser.GameObjects.Graphics
  private scrollHovered = false
  private dragging = false
  private dragMoved = false
  private dragStartY = 0
  private dragStartScroll = 0

  constructor() {
    super(SCENES.collection)
  }

  preload(): void {
    preloadSceneBackground(this, 'collection')
    preloadCardArt(this)
  }

  create(): void {
    beginScene(this)
    this.cards = loadCards()
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)

    if (!focusedId || !this.cards.some((card) => card.id === focusedId)) {
      focusedId = this.store.state.owned[0]?.cardId ?? ''
    }

    addSceneBackground(this, 'collection')
    this.buildHeader()
    this.buildCards()
    this.buildInspector()
  }

  private buildHeader(): void {
    this.add.text(L.margin, 28, t('collection.title'), {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })

    this.add.text(L.margin, 70, t('collection.subtitle'), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
      shadow: TEXT_SHADOW,
    })

    // The card list scrolls under the header; the tabs must stay on top of it.
    addSceneNav(this, SCENES.collection, 38, NAV_START_X, NAV_RAISED_DEPTH)

    const right = PANEL_X - L.margin
    this.add
      .text(right, 28, t('common.gold', { gold: this.store.state.gold }), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.gold),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(1, 0)
    this.add
      .text(right, 58, t('common.stones', { stones: this.store.state.stones }), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(1, 0)

    if (this.store.warning) {
      this.add.text(L.margin, 98, t('meta.incompatibleSave'), {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.warning),
        wordWrap: { width: PANEL_X - L.margin - L.edge, useAdvancedWrap: true },
        shadow: TEXT_SHADOW,
      })
    }
  }

  private buildCards(): void {
    const rows = buildCollectionRows(this.cards, this.store.state.owned)
    this.geometry = collectionGeometry(rows.length)
    scrollY = clampScroll(scrollY, this.geometry.maxScroll)

    this.cardLayer = this.add.container(0, cardLayerY(scrollY))
    // Phaser 4 only renders GeometryMask with the Canvas renderer. The game
    // runs on WebGL, so the scroll viewport is clipped with a filter mask
    // instead; it uses screen-space coordinates, not the scrolling container.
    Phaser.Actions.AddMaskShape(this.cardLayer, {
      shape: 'rectangle',
      region: new Phaser.Geom.Rectangle(
        0,
        this.geometry.viewportTop,
        PANEL_X,
        this.geometry.viewportHeight,
      ),
    })

    // The filter mask clips rendering but not input hit areas. Without this
    // shield a scrolled card keeps an invisible hit area under the header and
    // steals hover/click from the nav pills. Nav sits above it
    // (NAV_RAISED_DEPTH), cards below; the shield keeps the default cursor.
    this.add
      .rectangle(
        PANEL_X / 2,
        this.geometry.viewportTop / 2,
        PANEL_X,
        this.geometry.viewportTop,
        0x05030a,
        0.001,
      )
      .setDepth(50)
      .setInteractive()

    rows.forEach((row, rowIndex) => {
      const y = this.geometry.gridTop + rowIndex * this.geometry.rowStep
      const label = this.add
        .text(this.geometry.labelX, y + this.geometry.cardHeight / 2, factionName(row.faction), {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(FACTION_COLORS[row.faction]),
        })
        .setOrigin(0, 0.5)
      this.cardLayer.add(label)

      row.cells.forEach((cell, columnIndex) => {
        const x = this.geometry.gridLeft + columnIndex * this.geometry.columnStep
        if (cell.kind === 'empty') {
          this.buildEmptySlot(cell, x, y)
        } else {
          this.buildCard(cell, x, y)
        }
      })
    })

    this.buildScrollBar()
    this.bindScrollInput()
  }

  private buildCard(cell: CollectionCell, x: number, y: number): void {
    const card = cell.card
    if (!card) return

    const view = new CardView(
      this,
      x,
      y,
      this.vmFor(card, cell.owned),
      COLLECTION_CARD_SCALE,
    )
    this.cardLayer.add(view)
    view.setInteractive({ useHandCursor: true })
    view.on('pointerup', () => {
      if (this.dragMoved) return
      audio.play('press')
      focusedId = card.id
      restartScene(this)
    })

    if (card.id === focusedId) {
      const ring = this.add.graphics()
      ring.lineStyle(3, L.color.gold, 1)
      ring.strokeRoundedRect(
        x - 6,
        y - 6,
        this.geometry.cardWidth + 12,
        this.geometry.cardHeight + 12,
        18,
      )
      this.cardLayer.add(ring)
    }
  }

  private buildEmptySlot(cell: CollectionCell, x: number, y: number): void {
    const width = this.geometry.cardWidth
    const height = this.geometry.cardHeight
    const graphics = this.add.graphics()
    graphics.fillStyle(L.color.surface2, 0.65)
    graphics.fillRoundedRect(x - 10, y - 10, width + 20, height + 20, 18)
    graphics.lineStyle(2, L.color.line, 1)
    graphics.strokeRoundedRect(x - 10, y - 10, width + 20, height + 20, 18)
    this.cardLayer.add(graphics)

    const glyph = this.add
      .text(x + width / 2, y + height / 2 - 16, CLASS_GLYPHS[cell.cls], {
        fontFamily: L.family.sans,
        fontSize: '42px',
        color: colorToCss(L.color.mute),
      })
      .setOrigin(0.5)
    const caption = this.add
      .text(x + width / 2, y + height / 2 + 26, t('common.empty'), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)

    this.cardLayer.add(glyph)
    this.cardLayer.add(caption)
  }

  private buildScrollBar(): void {
    this.scrollBar = this.add.graphics()

    const indicator = collectionScrollIndicator(0, this.geometry.maxScroll, this.geometry)
    if (indicator.visible) {
      const hit = this.add
        .rectangle(
          indicator.trackX - 7,
          indicator.trackY,
          indicator.trackWidth + 14,
          indicator.trackHeight,
          0xffffff,
          0.001,
        )
        .setOrigin(0, 0)
        .setInteractive({ useHandCursor: true })

      hit
        .on('pointerover', () => {
          this.scrollHovered = true
          this.drawScrollBar()
        })
        .on('pointerout', () => {
          this.scrollHovered = false
          this.drawScrollBar()
        })
        .on('pointerdown', (pointer: Phaser.Input.Pointer) => {
          const ratio = Phaser.Math.Clamp(
            (pointer.y - indicator.trackY) / Math.max(indicator.trackHeight, 1),
            0,
            1,
          )
          this.setScroll(ratio * this.geometry.maxScroll)
        })
    }

    this.drawScrollBar()
  }

  private drawScrollBar(): void {
    this.scrollBar.clear()
    const indicator = collectionScrollIndicator(
      scrollY,
      this.geometry.maxScroll,
      this.geometry,
    )
    if (!indicator.visible) return

    this.scrollBar.fillStyle(L.scroll.track, 1)
    this.scrollBar.fillRoundedRect(
      indicator.trackX,
      indicator.trackY,
      indicator.trackWidth,
      indicator.trackHeight,
      indicator.trackWidth / 2,
    )
    this.scrollBar.fillStyle(
      this.scrollHovered ? L.scroll.thumbHover : L.scroll.thumb,
      0.95,
    )
    this.scrollBar.fillRoundedRect(
      indicator.trackX,
      indicator.thumbY,
      indicator.trackWidth,
      indicator.thumbHeight,
      indicator.trackWidth / 2,
    )
  }

  private bindScrollInput(): void {
    const inCardArea = (pointer: Phaser.Input.Pointer) =>
      pointer.x < PANEL_X &&
      pointer.y >= this.geometry.viewportTop &&
      pointer.y <= this.geometry.viewportBottom

    const onWheel = (
      pointer: Phaser.Input.Pointer,
      _gameObjects: unknown,
      _deltaX: number,
      deltaY: number,
    ) => {
      if (!inCardArea(pointer)) return
      this.setScroll(scrollY + deltaY)
    }

    const onPointerDown = (pointer: Phaser.Input.Pointer) => {
      if (!inCardArea(pointer)) return
      this.dragging = true
      this.dragMoved = false
      this.dragStartY = pointer.y
      this.dragStartScroll = scrollY
    }

    const onPointerMove = (pointer: Phaser.Input.Pointer) => {
      if (!this.dragging || !pointer.isDown) return
      const delta = pointer.y - this.dragStartY
      if (Math.abs(delta) > 6) this.dragMoved = true
      if (this.dragMoved) {
        this.setScroll(
          dragScroll(this.dragStartScroll, this.dragStartY, pointer.y, this.geometry.maxScroll),
        )
      }
    }

    const onPointerUp = () => {
      this.dragging = false
    }

    this.input.on('wheel', onWheel)
    this.input.on('pointerdown', onPointerDown)
    this.input.on('pointermove', onPointerMove)
    this.input.on('pointerup', onPointerUp)

    this.events.once('shutdown', () => {
      this.input.off('wheel', onWheel)
      this.input.off('pointerdown', onPointerDown)
      this.input.off('pointermove', onPointerMove)
      this.input.off('pointerup', onPointerUp)
    })
  }

  private setScroll(value: number): void {
    scrollY = clampScroll(value, this.geometry.maxScroll)
    this.cardLayer.y = cardLayerY(scrollY)
    this.drawScrollBar()
  }

  private vmFor(card: Card, owned: OwnedCard | null): CardVM {
    const stats = card.levels[(owned?.level ?? 1) - 1] ?? card.levels[0]
    const progress = owned ? xpProgress(owned, this.cards) : null
    const span = progress ? Math.max(progress.nextFloor - progress.currentFloor, 1) : 1

    return {
      id: card.id,
      name: owned ? cardName(card.id, card.name) : t('collection.closedBossName'),
      faction: card.faction,
      cls: card.cls,
      level: owned?.level ?? 1,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      dmg: stats.dmg,
      speed: stats.speed,
      xp: progress?.atMaxLevel ? 1 : Math.max((progress?.xp ?? 0) - (progress?.currentFloor ?? 0), 0),
      xpMax: progress?.atMaxLevel ? 1 : span,
      artifact: null,
      traitActive: false,
      locked: owned ? undefined : true,
    }
  }

  private previewVm(card: Card, level: number): CardVM {
    const stats = card.levels[level - 1] ?? card.levels[0]
    return {
      id: `${card.id}#${level}`,
      name: cardName(card.id, card.name),
      faction: card.faction,
      cls: card.cls,
      level,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      dmg: stats.dmg,
      speed: stats.speed,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive: false,
    }
  }

  private buildInspector(): void {
    this.panelLayer = this.add.container(0, 0)
    const before = new Set(this.children.list)

    this.add
      .rectangle(
        PANEL_X + L.panelW / 2,
        VIEW.H / 2,
        L.panelW,
        VIEW.H,
        L.color.surface,
        L.background.panelAlpha,
      )
      .setStrokeStyle(2, L.color.line)

    const card = this.cards.find((item) => item.id === focusedId)
    if (card) {
      const owned = this.store.state.owned.find((item) => item.cardId === card.id)
      if (owned) {
        this.buildOwnedInspector(card, owned)
        this.buildBanner(520)
      } else {
        this.buildLockedInspector(card)
        // No evolution block for locked bosses, so the banner moves up to keep
        // the panel from opening a large empty gap.
        this.buildBanner(300)
      }
    }

    this.buildGoalTracker()

    // Everything created above belongs to the fixed right panel. Moving the
    // objects into its own container keeps them outside the cards mask.
    const added = this.children.list.filter(
      (child) => child !== this.panelLayer && !before.has(child),
    )
    this.panelLayer.add(added)
  }

  private buildOwnedInspector(card: Card, owned: OwnedCard): void {
    const progress = xpProgress(owned, this.cards)
    const check = checkLevelUp(this.store.state, owned.cardId, this.cards)

    this.add.text(PANEL_X + L.margin, 116, cardName(card.id, card.name), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })
    this.add.text(
      PANEL_X + L.margin,
      150,
      t('common.factionLine', {
        faction: factionName(card.faction),
        cls: className(card.cls),
        level: owned.level,
      }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )

    const xpLabel = progress.atMaxLevel
      ? t('collection.xpMax', { xp: progress.xp })
      : t('collection.xpProgress', { xp: progress.xp, xpMax: progress.requiredXp })
    this.add.text(PANEL_X + L.margin, 178, xpLabel, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.xp),
    })

    const barW = L.panelW - L.margin * 2
    const barY = 204
    this.add
      .rectangle(PANEL_X + L.margin, barY, barW, 8, L.color.overlay)
      .setOrigin(0, 0.5)
    this.add
      .rectangle(PANEL_X + L.margin, barY, barW * progress.ratio, 8, L.color.xp)
      .setOrigin(0, 0.5)

    const buttonY = 250
    addOutlineButton(this, {
      x: PANEL_X + L.panelW / 2,
      y: buttonY,
      width: L.panelW - L.margin * 2,
      height: 46,
      label: this.levelUpLabel(check),
      enabled: check.ok,
      primary: check.ok,
      onClick: () => this.applyLevelUp(owned.cardId),
    })

    this.add.text(PANEL_X + L.margin, 300, t('collection.evolution'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    const evoY = 330
    const evoStep = 130
    for (let level = 1; level <= 3; level += 1) {
      const index = level - 1
      new CardView(this, PANEL_X + 30 + index * evoStep, evoY, this.previewVm(card, level), 0.36)
    }
  }

  private buildLockedInspector(card: Card): void {
    this.add.text(PANEL_X + L.margin, 116, t('collection.closedBoss'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.dim),
    })
    this.add.text(
      PANEL_X + L.margin,
      150,
      `${factionName(card.faction)} · ${className(card.cls)}`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )
    this.add.text(PANEL_X + L.margin, 196, t('collection.chains'), {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.warning),
    })
    this.add.text(PANEL_X + L.margin, 232, t('collection.closedBossHint'), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.mute),
      wordWrap: { width: L.panelW - L.margin * 2, useAdvancedWrap: true },
    })
  }

  private buildGoalTracker(): void {
    addGoalTracker(this, this.store.state, {
      x: PANEL_X + L.margin,
      y: 760,
      width: L.panelW - L.margin * 2,
    })
  }

  private buildBanner(top: number): void {
    this.add.text(PANEL_X + L.margin, top, t('collection.banner'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    const factions = bannerFactions(this.store.state.squad, this.cards)
    this.add.text(
      PANEL_X + L.margin,
      top + 30,
      factions.length > 0
        ? t('collection.bannersActive')
        : t('collection.bannerHint'),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(factions.length > 0 ? L.color.success : L.color.dim),
        wordWrap: { width: L.panelW - L.margin * 2, useAdvancedWrap: true },
      },
    )

    if (factions.length === 0) return

    const graphics = this.add.graphics()
    const spacing = 76
    const iconY = top + 100
    const startX = PANEL_X + L.panelW / 2 - ((factions.length - 1) * spacing) / 2

    factions.forEach((faction, index) => {
      const x = startX + index * spacing
      const color = FACTION_COLORS[faction]
      graphics.fillStyle(color, 0.12)
      graphics.fillCircle(x, iconY, 36)
      graphics.fillStyle(L.color.overlay, 1)
      graphics.fillCircle(x, iconY, 26)
      graphics.lineStyle(2, color, 1)
      graphics.strokeCircle(x, iconY, 26)
      drawFactionIcon(graphics, faction, x, iconY, color)
    })
  }

  private levelUpLabel(check: LevelUpCheck): string {
    if (check.ok) return t('collection.upgrade', { cost: check.cost })
    if (check.reason === 'max-level') return t('collection.maxLevel')
    if (check.reason === 'not-enough-xp') return t('collection.lowXp', { xp: check.xp, required: check.requiredXp })
    if (check.reason === 'not-enough-stones') return t('collection.needStones', { cost: check.cost })
    return t('collection.unavailable')
  }

  private applyLevelUp(cardId: string): void {
    const result = levelUp(this.store.state, cardId, this.cards)
    if (!result.ok) return

    audio.play('levelUp')
    unlockBosses(this.store.state, this.cards)
    this.store.save()
    restartScene(this)
  }
}
