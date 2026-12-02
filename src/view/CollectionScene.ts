import Phaser from 'phaser'
import { loadCards } from '../engine/cards.ts'
import { MetaStore, type OwnedCard } from '../engine/meta.ts'
import {
  artForLevel,
  checkLevelUp,
  levelUp,
  unlockBosses,
  xpProgress,
} from '../engine/progression.ts'
import type { Card } from '../engine/types.ts'
import {
  CLASS_GLYPHS,
  CLASS_LABELS,
  FACTION_COLORS,
  FACTION_LABELS,
  colorToCss,
} from './presentation.ts'

const GAME_WIDTH = 960
const GAME_HEIGHT = 720

const COLUMNS = 4
const CARD_WIDTH = 216
const CARD_HEIGHT = 108
const GAP_X = 16
const GAP_Y = 8
const GRID_TOP = 112
const GRID_LEFT = (GAME_WIDTH - (COLUMNS * CARD_WIDTH + (COLUMNS - 1) * GAP_X)) / 2

const ART_WIDTH = 46
const ART_HEIGHT = 80
const BAR_WIDTH = 150
const BAR_HEIGHT = 7
const BUTTON_WIDTH = 150
const BUTTON_HEIGHT = 20

interface CollectionEntry {
  card: Card
  owned: OwnedCard | null
}

/**
 * Collection view. All progression math (costs, thresholds, boss unlock) is
 * delegated to `progression.ts`; the scene only lays out and displays it.
 */
export class CollectionScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []

  constructor() {
    super('collection')
  }

  create(): void {
    this.cards = loadCards()
    this.store = MetaStore.load()

    this.buildHeader()
    this.buildGrid()
    this.buildFooter()
  }

  private buildHeader(): void {
    this.add.text(40, 26, 'Коллекция', {
      fontFamily: 'Georgia, serif',
      fontSize: '30px',
      color: '#efe9ff',
    })

    this.add.text(40, 66, 'Улучшение карт за камни · XP открывает порог', {
      fontFamily: 'Arial, sans-serif',
      fontSize: '14px',
      color: '#a79fc4',
    })

    this.add
      .text(GAME_WIDTH - 40, 26, `Золото: ${this.store.state.gold}`, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '18px',
        color: '#d9b45a',
      })
      .setOrigin(1, 0)

    this.add
      .text(GAME_WIDTH - 40, 52, `Камни: ${this.store.state.stones} ◆`, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '18px',
        color: '#8fd3ff',
      })
      .setOrigin(1, 0)

    if (this.store.warning) {
      this.add.text(40, 86, this.store.warning, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '11px',
        color: '#e0a63c',
        wordWrap: { width: GAME_WIDTH - 80, useAdvancedWrap: true },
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

    // Bosses that are not in the collection yet still take a slot, shown
    // behind chains. Once unlocked they move into the owned list above.
    for (const card of this.cards) {
      if (card.isBoss && !ownedIds.has(card.id)) {
        entries.push({ card, owned: null })
      }
    }

    entries.forEach((entry, index) => {
      const column = index % COLUMNS
      const row = Math.floor(index / COLUMNS)
      const x = GRID_LEFT + column * (CARD_WIDTH + GAP_X) + CARD_WIDTH / 2
      const y = GRID_TOP + row * (CARD_HEIGHT + GAP_Y) + CARD_HEIGHT / 2
      this.buildCard(entry, x, y)
    })
  }

  private buildCard(entry: CollectionEntry, x: number, y: number): void {
    const color = FACTION_COLORS[entry.card.faction]
    const css = colorToCss(color)

    this.add
      .rectangle(x, y, CARD_WIDTH, CARD_HEIGHT, 0x1d1930)
      .setStrokeStyle(2, color)

    if (!entry.owned) {
      this.buildLockedCard(entry.card, x, y, color)
      return
    }

    const owned = entry.owned
    const art = artForLevel(entry.card, owned.level)
    const progress = xpProgress(owned, this.cards)
    const check = checkLevelUp(this.store.state, owned.cardId, this.cards)

    const artX = x - CARD_WIDTH / 2 + ART_WIDTH / 2 + 8
    this.add
      .rectangle(artX, y, ART_WIDTH, ART_HEIGHT, 0x0f0c18)
      .setStrokeStyle(1, color)
    this.add
      .text(artX, y - 8, CLASS_GLYPHS[entry.card.cls], {
        fontFamily: 'Arial, sans-serif',
        fontSize: '26px',
        color: css,
      })
      .setOrigin(0.5)
    this.add
      .text(artX, y + 24, `ур. ${owned.level}`, {
        fontFamily: 'Arial, sans-serif',
        fontSize: '9px',
        color: '#cfc9e2',
      })
      .setOrigin(0.5)
    if (art) {
      this.add
        .text(artX, y + 34, art.art.split('/').pop() ?? '', {
          fontFamily: 'Consolas, monospace',
          fontSize: '6px',
          color: '#6f6888',
        })
        .setOrigin(0.5)
        .setAlpha(0.8)
    }

    const contentX = x - CARD_WIDTH / 2 + ART_WIDTH + 20
    this.add.text(contentX, y - CARD_HEIGHT / 2 + 10, entry.card.name, {
      fontFamily: 'Georgia, serif',
      fontSize: '14px',
      color: '#f4efe8',
      wordWrap: { width: CARD_WIDTH - ART_WIDTH - 30, useAdvancedWrap: true },
    })
    this.add.text(
      contentX,
      y - CARD_HEIGHT / 2 + 32,
      `${FACTION_LABELS[entry.card.faction]} · ${CLASS_LABELS[entry.card.cls]}`,
      {
        fontFamily: 'Arial, sans-serif',
        fontSize: '10px',
        color: css,
      },
    )

    const barY = y + 6
    this.add
      .rectangle(contentX, barY, BAR_WIDTH, BAR_HEIGHT, 0x0b0912)
      .setOrigin(0, 0.5)
      .setStrokeStyle(1, 0x4a4266)
    this.add
      .rectangle(contentX, barY, BAR_WIDTH * progress.ratio, BAR_HEIGHT - 2, color)
      .setOrigin(0, 0.5)

    const xpLabel = progress.atMaxLevel
      ? `XP ${progress.xp} · макс.`
      : `XP ${progress.xp} / ${progress.requiredXp}`
    this.add.text(contentX, barY + 8, xpLabel, {
      fontFamily: 'Arial, sans-serif',
      fontSize: '9px',
      color: '#b9b1d0',
    })

    const buttonY = y + CARD_HEIGHT / 2 - 16
    const buttonX = contentX + BUTTON_WIDTH / 2
    const button = this.add
      .rectangle(
        buttonX,
        buttonY,
        BUTTON_WIDTH,
        BUTTON_HEIGHT,
        check.ok ? 0x5a49b8 : 0x2a2540,
      )
      .setStrokeStyle(1, check.ok ? 0xd9b45a : 0x4a4266)

    this.add
      .text(buttonX, buttonY, this.levelUpLabel(check), {
        fontFamily: 'Arial, sans-serif',
        fontSize: '10px',
        color: check.ok ? '#ffffff' : '#8a83a3',
      })
      .setOrigin(0.5)

    if (!check.ok) return

    button.setInteractive({ useHandCursor: true })
    button.on('pointerdown', () => {
      const result = levelUp(this.store.state, owned.cardId, this.cards)
      if (!result.ok) return
      unlockBosses(this.store.state, this.cards)
      this.store.save()
      this.scene.restart()
    })
  }

  private levelUpLabel(check: ReturnType<typeof checkLevelUp>): string {
    if (check.ok) return `Улучшить · ${check.cost} ◆`
    if (check.reason === 'max-level') return 'Максимальный уровень'
    if (check.reason === 'not-enough-xp') return 'Мало XP'
    if (check.reason === 'not-enough-stones') return `Нужно ${check.cost} ◆`
    return 'Недоступно'
  }

  private buildLockedCard(card: Card, x: number, y: number, color: number): void {
    const css = colorToCss(color)
    const artX = x - CARD_WIDTH / 2 + ART_WIDTH / 2 + 8

    this.add
      .rectangle(artX, y, ART_WIDTH, ART_HEIGHT, 0x0a0810)
      .setStrokeStyle(1, 0x3a3353)
    this.add
      .text(artX, y, CLASS_GLYPHS[card.cls], {
        fontFamily: 'Arial, sans-serif',
        fontSize: '26px',
        color: css,
      })
      .setOrigin(0.5)
      .setAlpha(0.35)

    const contentX = x - CARD_WIDTH / 2 + ART_WIDTH + 20
    this.add.text(contentX, y - CARD_HEIGHT / 2 + 12, 'Закрытый босс', {
      fontFamily: 'Georgia, serif',
      fontSize: '14px',
      color: '#b9b1d0',
    })
    this.add.text(contentX, y - CARD_HEIGHT / 2 + 34, FACTION_LABELS[card.faction], {
      fontFamily: 'Arial, sans-serif',
      fontSize: '10px',
      color: css,
    })
    this.add.text(contentX, y + 24, 'Цепи не сняты', {
      fontFamily: 'Arial, sans-serif',
      fontSize: '10px',
      color: '#8a83a3',
    })

    this.add.rectangle(x, y, CARD_WIDTH, 4, 0x8a7fae).setAngle(24).setAlpha(0.8)
    this.add.rectangle(x, y, CARD_WIDTH, 4, 0x8a7fae).setAngle(-24).setAlpha(0.8)
    this.add
      .text(x, y, '🔒', {
        fontFamily: 'Arial, sans-serif',
        fontSize: '24px',
        color: '#efe9ff',
      })
      .setOrigin(0.5)
  }

  private buildFooter(): void {
    this.add
      .text(
        GAME_WIDTH / 2,
        GAME_HEIGHT - 16,
        'Открыть коллекцию напрямую: ?scene=collection',
        {
          fontFamily: 'Arial, sans-serif',
          fontSize: '11px',
          color: '#6f6888',
        },
      )
      .setOrigin(0.5)
  }
}
