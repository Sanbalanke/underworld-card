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
import { CardView, drawFactionIcon, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { L, VIEW, gridX } from './layout.ts'
import { CLASS_LABELS, FACTION_COLORS, FACTION_LABELS, colorToCss } from './presentation.ts'
import { SCENES } from './routing.ts'

const COLUMNS = 4
const CARD_SCALE = 0.7
const CARD_W = L.cardW * CARD_SCALE
const CARD_H = L.cardH * CARD_SCALE
const GRID_TOP = L.headerH + L.margin
const ROW_STEP = CARD_H + L.gap
const PANEL_X = VIEW.W - L.panelW

let focusedId = ''

interface CollectionEntry {
  card: Card
  owned: OwnedCard | null
}

/**
 * Collection view. Save state and progression are owned by `MetaStore` and
 * `progression.ts`; the scene only lays out cards and forwards decisions.
 */
export class CollectionScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []

  constructor() {
    super(SCENES.collection)
  }

  create(): void {
    this.cards = loadCards()
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)

    if (!focusedId || !this.cards.some((card) => card.id === focusedId)) {
      focusedId = this.store.state.owned[0]?.cardId ?? ''
    }

    this.buildHeader()
    this.buildGrid()
    this.buildInspector()
  }

  private buildHeader(): void {
    this.add.text(L.margin, 28, 'Коллекция', {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
    })

    this.add.text(L.margin, 70, 'Улучшение карт за камни · XP открывает порог', {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
    })

    const nav = this.add
      .text(L.margin + 200, 38, '→ Бой', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
    nav.on('pointerdown', () => this.scene.start(SCENES.combat))

    const squadNav = this.add
      .text(L.margin + 340, 38, '→ Отряд', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
    squadNav.on('pointerdown', () => this.scene.start(SCENES.squad))

    const menuNav = this.add
      .text(L.margin + 480, 38, '→ Меню', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
    menuNav.on('pointerdown', () => this.scene.start(SCENES.menu))

    const shopNav = this.add
      .text(L.margin + 620, 38, '→ Магазин', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
    shopNav.on('pointerdown', () => this.scene.start(SCENES.shop))

    const right = PANEL_X - L.margin
    this.add
      .text(right, 28, `Золото: ${this.store.state.gold}`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(1, 0)
    this.add
      .text(right, 58, `Камни: ${this.store.state.stones} ◆`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setOrigin(1, 0)

    if (this.store.warning) {
      this.add.text(L.margin, 98, this.store.warning, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.warning),
        wordWrap: { width: PANEL_X - L.margin * 2, useAdvancedWrap: true },
      })
    }
  }

  private buildGrid(): void {
    const ownedIds = new Set(this.store.state.owned.map((card) => card.cardId))
    const entries: CollectionEntry[] = []

    for (const ownedCard of this.store.state.owned) {
      const card = this.cards.find((item) => item.id === ownedCard.cardId)
      if (card) entries.push({ card, owned: ownedCard })
    }

    // Bosses that are not owned yet still take a slot behind chains. Once
    // `unlockBosses` adds them to `owned` they move into the list above.
    for (const card of this.cards) {
      if (card.isBoss && !ownedIds.has(card.id)) {
        entries.push({ card, owned: null })
      }
    }

    entries.forEach((entry, index) => {
      const row = Math.floor(index / COLUMNS)
      const x = gridX(index, COLUMNS) + (L.cellW - CARD_W) / 2
      const y = GRID_TOP + row * ROW_STEP
      this.buildCard(entry, x, y)
    })
  }

  private buildCard(entry: CollectionEntry, x: number, y: number): void {
    const card = new CardView(this, x, y, this.vmFor(entry), CARD_SCALE)
    card.setInteractive({ useHandCursor: true })
    card.on('pointerdown', () => {
      focusedId = entry.card.id
      this.scene.restart()
    })

    if (entry.card.id === focusedId) {
      const ring = this.add.graphics()
      ring.lineStyle(3, L.color.gold, 1)
      ring.strokeRoundedRect(x - 6, y - 6, CARD_W + 12, CARD_H + 12, 18)
    }
  }

  private vmFor(entry: CollectionEntry): CardVM {
    const stats = entry.card.levels[(entry.owned?.level ?? 1) - 1] ?? entry.card.levels[0]
    const progress = entry.owned ? xpProgress(entry.owned, this.cards) : null
    const span = progress ? Math.max(progress.nextFloor - progress.currentFloor, 1) : 1

    return {
      id: entry.card.id,
      name: entry.owned ? entry.card.name : 'Закрытый босс',
      faction: entry.card.faction,
      cls: entry.card.cls,
      level: entry.owned?.level ?? 1,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      xp: progress?.atMaxLevel ? 1 : Math.max((progress?.xp ?? 0) - (progress?.currentFloor ?? 0), 0),
      xpMax: progress?.atMaxLevel ? 1 : span,
      artifact: null,
      traitActive: false,
      locked: entry.owned ? undefined : true,
    }
  }

  private previewVm(card: Card, level: number): CardVM {
    const stats = card.levels[level - 1] ?? card.levels[0]
    return {
      id: `${card.id}#${level}`,
      name: card.name,
      faction: card.faction,
      cls: card.cls,
      level,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive: false,
    }
  }

  private buildInspector(): void {
    this.add
      .rectangle(PANEL_X + L.panelW / 2, VIEW.H / 2, L.panelW, VIEW.H, L.color.surface)
      .setStrokeStyle(2, L.color.line)

    const card = this.cards.find((item) => item.id === focusedId)
    if (!card) return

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

  private buildOwnedInspector(card: Card, owned: OwnedCard): void {
    const progress = xpProgress(owned, this.cards)
    const check = checkLevelUp(this.store.state, owned.cardId, this.cards)

    this.add.text(PANEL_X + L.margin, 116, card.name, {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })
    this.add.text(
      PANEL_X + L.margin,
      150,
      `${FACTION_LABELS[card.faction]} · ${CLASS_LABELS[card.cls]} · ур. ${owned.level}`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )

    const xpLabel = progress.atMaxLevel
      ? `XP ${progress.xp} · максимум`
      : `XP ${progress.xp} / ${progress.requiredXp}`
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
    const button = this.add
      .rectangle(
        PANEL_X + L.panelW / 2,
        buttonY,
        L.panelW - L.margin * 2,
        46,
        check.ok ? L.color.accent : L.color.surface2,
      )
      .setStrokeStyle(2, check.ok ? L.color.gold : L.color.line)
    this.add
      .text(PANEL_X + L.panelW / 2, buttonY, this.levelUpLabel(check), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(check.ok ? L.color.ink : L.color.mute),
      })
      .setOrigin(0.5)

    if (check.ok) {
      button.setInteractive({ useHandCursor: true })
      button.on('pointerdown', () => this.applyLevelUp(owned.cardId))
    }

    this.add.text(PANEL_X + L.margin, 300, 'Эволюция', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    const evoY = 330
    const evoStep = 130
    for (let level = 1; level <= 3; level += 1) {
      const index = level - 1
      new CardView(this, PANEL_X + 30 + index * evoStep, evoY, this.previewVm(card, level), 0.36)
      if (index < 2) {
        this.add
          .text(PANEL_X + 30 + index * evoStep + 112, evoY + 70, '➜', {
            fontFamily: L.family.sans,
            fontSize: L.font.h2,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0.5)
      }
    }
  }

  private buildLockedInspector(card: Card): void {
    this.add.text(PANEL_X + L.margin, 116, 'Закрытый босс', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.dim),
    })
    this.add.text(
      PANEL_X + L.margin,
      150,
      `${FACTION_LABELS[card.faction]} · ${CLASS_LABELS[card.cls]}`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )
    this.add.text(PANEL_X + L.margin, 196, 'Цепи не сняты', {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.warning),
    })
    this.add.text(PANEL_X + L.margin, 232, 'Босс откроется при прокачке фракции.', {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.mute),
      wordWrap: { width: L.panelW - L.margin * 2, useAdvancedWrap: true },
    })
  }

  private buildBanner(top: number): void {
    this.add.text(PANEL_X + L.margin, top, 'Знамя отряда', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    const factions = bannerFactions(this.store.state.squad, this.cards)
    this.add.text(
      PANEL_X + L.margin,
      top + 30,
      factions.length > 0
        ? 'Баннеры боссов отряда активны'
        : 'Босс в отряде активирует знамя',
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
    if (check.ok) return `Улучшить · ${check.cost} ◆`
    if (check.reason === 'max-level') return 'Максимальный уровень'
    if (check.reason === 'not-enough-xp') return `Мало XP · ${check.xp} / ${check.requiredXp}`
    if (check.reason === 'not-enough-stones') return `Нужно ${check.cost} ◆`
    return 'Недоступно'
  }

  private applyLevelUp(cardId: string): void {
    const result = levelUp(this.store.state, cardId, this.cards)
    if (!result.ok) return

    unlockBosses(this.store.state, this.cards)
    this.store.save()
    this.scene.restart()
  }
}
