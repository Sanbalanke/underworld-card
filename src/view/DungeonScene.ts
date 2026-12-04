import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { loadCards } from '../engine/cards.ts'
import {
  availableCardIds,
  canDeployCard,
  isEliminated,
} from '../engine/dungeon.ts'
import {
  canEvacuate,
  enemyAt,
  enemyCombatant,
  finishRun,
  goldEarned,
  loadDungeonDefinitions,
  playMetaDungeonRound,
  roundGold,
  runDungeon,
  runOutcome,
  stonesEarned,
  startRun,
  type DungeonDefinition,
  type DungeonEnemyConfig,
  type RunResolution,
} from '../engine/dungeonMeta.ts'
import { MetaStore, type MetaRun } from '../engine/meta.ts'
import { xpProgress } from '../engine/progression.ts'
import {
  bannerFactions,
  baseCardId,
  isSquadComplete,
  squadRunCards,
} from '../engine/squad.ts'
import type { Card } from '../engine/types.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { L, VIEW } from './layout.ts'
import { CLASS_LABELS, FACTION_LABELS, colorToCss } from './presentation.ts'
import { SCENES } from './routing.ts'

const CARD_SCALE = 0.56
const CARD_W = L.cardW * CARD_SCALE
const CARD_H = L.cardH * CARD_SCALE
const ENEMY_SCALE = 0.5
const PANEL_X = VIEW.W - L.panelW
const PANEL_MID = PANEL_X + L.panelW / 2
const GRID_COLUMNS = 5
const GRID_GAP = 20
const GRID_TOP = 170
const GRID_WIDTH = GRID_COLUMNS * CARD_W + (GRID_COLUMNS - 1) * GRID_GAP
const GRID_LEFT = (PANEL_X - GRID_WIDTH) / 2

/**
 * Dungeon meta-cycle view. Round resolution, rewards and XP live in
 * `dungeonMeta.ts`; this scene only renders the run and forwards decisions to
 * `MetaStore`, which autosaves after every round and every resolution.
 */
export class DungeonScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []
  private definitions: DungeonDefinition[] = []
  private run: MetaRun | null = null
  private resolution: RunResolution | null = null
  private busy = false

  constructor() {
    super(SCENES.dungeon)
  }

  create(): void {
    this.cards = loadCards()
    this.definitions = loadDungeonDefinitions(this.cards)
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)
    this.busy = false

    const stored = this.store.state.run
    this.run = stored?.kind === 'dungeon' ? stored : null

    this.buildBackground()

    if (this.resolution) {
      const resolution = this.resolution
      this.resolution = null
      this.showResults(resolution)
      return
    }

    if (this.run) {
      const outcome = runOutcome(this.run)
      if (outcome !== null) {
        this.finish(outcome)
        return
      }
      this.buildRun(this.run)
      return
    }

    this.buildStart()
  }

  private buildBackground(): void {
    this.add
      .rectangle(PANEL_MID, VIEW.H / 2, L.panelW, VIEW.H, L.color.surface)
      .setStrokeStyle(2, L.color.line)
  }

  private buildHeader(title: string, subtitle: string): void {
    this.add.text(L.margin, 28, title, {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
    })

    this.add.text(L.margin, 70, subtitle, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
    })

    this.nav(L.margin + 460, 38, '→ Отряд', SCENES.squad)
    this.nav(L.margin + 600, 38, '→ Коллекция', SCENES.collection)
    this.nav(L.margin + 760, 38, '→ Меню', SCENES.menu)
  }

  private nav(x: number, y: number, label: string, scene: string): void {
    this.add
      .text(x, y, label, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scene.start(scene))
  }

  private buildStart(): void {
    this.buildHeader('Подземелье', 'Три данжа · 9 раундов и босс в каждом')

    if (!isSquadComplete(this.store.state.squad, this.cards)) {
      this.add.text(L.margin, 140, 'Сначала соберите отряд 2/2/2/2/1.', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.warning),
      })
      this.textButton(L.margin + 130, 190, 260, 56, '→ В отряд', 'squad', true)
      return
    }

    this.add.text(L.margin, 130, 'Выберите данж', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    this.definitions.forEach((definition, index) => {
      this.buildDungeonChoice(definition, index)
    })
  }

  private buildDungeonChoice(definition: DungeonDefinition, index: number): void {
    const width = 400
    const height = 320
    const gap = 30
    const x = L.margin + index * (width + gap)
    const y = 190
    const boss = this.cards.find((card) => card.id === definition.boss.cardId)
    const levels = definition.rounds.map((round) => round.level)
    const maxLevel = Math.max(...levels)

    const rect = this.add
      .rectangle(x, y, width, height, L.color.surface2)
      .setOrigin(0, 0)
      .setStrokeStyle(2, L.color.line)
      .setInteractive({ useHandCursor: true })
    rect.on('pointerdown', () => this.begin(definition))

    this.add.text(x + 24, y + 22, definition.name, {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })
    this.add.text(
      x + 24,
      y + 58,
      `${definition.rounds.length} раундов · босс: ${boss?.name ?? definition.boss.cardId}`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
        wordWrap: { width: width - 48, useAdvancedWrap: true },
      },
    )
    this.add.text(x + 24, y + 104, `Уровень врагов: ${maxLevel}`, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.ink),
    })
    this.add
      .text(x + 24, y + height - 64, 'Начать забег', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
      })
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.begin(definition))
  }

  private begin(definition: DungeonDefinition): void {
    if (!isSquadComplete(this.store.state.squad, this.cards)) return

    const runCards = squadRunCards(
      this.store.state.squad,
      this.store.state.owned,
      this.cards,
    )
    const run = startRun(runCards, definition.id, {
      playerTraits: bannerFactions(this.store.state.squad, this.cards),
    })

    this.store.decide((state) => {
      state.run = run
    })
    this.run = run
    this.scene.restart()
  }

  private buildRun(run: MetaRun): void {
    const definition = runDungeon(run)
    const current = Math.min(run.dungeon.round, balance.dungeon.bossRound)
    const total = balance.dungeon.bossRound

    this.buildHeader(
      definition.name,
      `Раунд ${current}/${total} · ${definition.rounds.length} обычных + босс`,
    )

    this.buildRoster(run)
    this.buildEnemy(definition, run)
    this.buildSidebar(definition, run)
  }

  private buildRoster(run: MetaRun): void {
    const available = new Set(availableCardIds(run.dungeon))

    this.add.text(L.margin, 105, 'Отряд', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    this.add.text(L.margin, 133, 'Клик по доступной карте отправляет её в бой', {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
    })

    run.dungeon.cards.forEach((card, index) => {
      const column = index % GRID_COLUMNS
      const row = Math.floor(index / GRID_COLUMNS)
      const x = GRID_LEFT + column * (CARD_W + GRID_GAP)
      const y = GRID_TOP + row * (CARD_H + GRID_GAP)
      const view = new CardView(this, x, y, this.runCardVm(run, card), CARD_SCALE)
      const isAvailable = available.has(card.cardId)

      if (isAvailable) {
        const ring = this.add.graphics()
        ring.lineStyle(3, L.color.gold, 1)
        ring.strokeRoundedRect(x - 4, y - 4, CARD_W + 8, CARD_H + 8, 16)

        this.add
          .text(x + CARD_W / 2, y + CARD_H + 8, 'В бой', {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.success),
          })
          .setOrigin(0.5, 0)

        view
          .setInteractive({ useHandCursor: true })
          .on('pointerdown', () => this.deploy(card.cardId))
        return
      }

      this.add
        .rectangle(x, y, CARD_W, CARD_H, 0x000000, 0.58)
        .setOrigin(0, 0)
      this.add
        .text(x + CARD_W / 2, y + CARD_H + 8, this.unavailableLabel(run, card), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.mute),
        })
        .setOrigin(0.5, 0)
    })
  }

  private buildEnemy(definition: DungeonDefinition, run: MetaRun): void {
    const config = enemyAt(definition, run.dungeon.round)

    this.add.text(PANEL_X + L.margin, 105, 'Следующий враг', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    if (!config) {
      this.add.text(PANEL_X + L.margin, 146, 'Раунды закончились', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.mute),
      })
      return
    }

    const enemyWidth = L.cardW * ENEMY_SCALE
    const x = PANEL_X + (L.panelW - enemyWidth) / 2
    new CardView(this, x, 146, this.enemyVm(config), ENEMY_SCALE)

    const card = this.cards.find((entry) => entry.id === config.cardId)
    const isBoss = run.dungeon.round === balance.dungeon.bossRound
    this.add
      .text(
        PANEL_MID,
        382,
        `${card?.name ?? config.cardId} · ур. ${config.level}`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(isBoss ? L.color.danger : L.color.dim),
        },
      )
      .setOrigin(0.5)
    this.add
      .text(
        PANEL_MID,
        404,
        isBoss
          ? 'БОСС · трейт врага активен'
          : `${card ? FACTION_LABELS[card.faction] : ''} · ${card ? CLASS_LABELS[card.cls] : ''}`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(isBoss ? L.color.danger : L.color.mute),
        },
      )
      .setOrigin(0.5)
  }

  private buildSidebar(definition: DungeonDefinition, run: MetaRun): void {
    const roundsPlayed = run.dungeon.results.length
    const nextRound = Math.min(run.dungeon.round, balance.dungeon.bossRound)
    const currentGold = goldEarned(run)
    const currentStones = stonesEarned(run, 'evacuated')

    this.add.text(PANEL_X + L.margin, 470, 'Забег', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    this.add.text(
      PANEL_X + L.margin,
      504,
      `Сыграно раундов: ${roundsPlayed}`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )
    this.add.text(
      PANEL_X + L.margin,
      530,
      `Золото за забег: ${currentGold}`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.gold),
      },
    )
    this.add.text(
      PANEL_X + L.margin,
      556,
      `Камни за 9-й раунд: ${currentStones} ◆`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.xp),
      },
    )
    this.add.text(
      PANEL_X + L.margin,
      590,
      `Награда за раунд: ${roundGold(run.dungeon.seed, nextRound)} золота`,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
      },
    )
    this.add.text(
      PANEL_X + L.margin,
      616,
      definition.name,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.mute),
      },
    )

    const evacuate = canEvacuate(run)
    const button = this.add
      .rectangle(
        PANEL_MID,
        VIEW.H - 80,
        L.panelW - L.margin * 2,
        58,
        evacuate ? L.color.danger : L.color.surface2,
      )
      .setStrokeStyle(2, evacuate ? L.color.warning : L.color.line)

    this.add
      .text(
        PANEL_MID,
        VIEW.H - 80,
        evacuate ? 'Эвакуация' : 'Эвакуация после 9-го раунда',
        {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(evacuate ? L.color.ink : L.color.mute),
        },
      )
      .setOrigin(0.5)

    if (evacuate) {
      button
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.finish('evacuated'))
    }
  }

  private unavailableLabel(run: MetaRun, card: { cardId: string; isBoss: boolean }): string {
    if (isEliminated(run.dungeon, card.cardId)) return 'Выбыл'
    if (card.isBoss) {
      return `Только раунд ${balance.dungeon.bossCardDeployRound}`
    }
    return 'Отдых'
  }

  private deploy(cardId: string): void {
    if (!this.run || this.busy) return
    if (!canDeployCard(this.run.dungeon, cardId)) return

    const definition = runDungeon(this.run)
    const config = enemyAt(definition, this.run.dungeon.round)
    if (!config) return

    this.busy = true
    playMetaDungeonRound(
      this.store,
      this.run,
      cardId,
      enemyCombatant(config, this.cards),
    )

    const outcome = runOutcome(this.run)
    if (outcome !== null) {
      this.busy = false
      this.finish(outcome)
      return
    }

    this.scene.restart()
  }

  private finish(outcome: 'cleared' | 'evacuated' | 'failed'): void {
    if (!this.run || this.busy) return

    this.busy = true
    const resolution = finishRun(this.store, this.run, outcome)
    this.run = null
    this.resolution = resolution
    this.scene.restart()
  }

  private showResults(resolution: RunResolution): void {
    const title =
      resolution.outcome === 'cleared'
        ? 'Босс повержен'
        : resolution.outcome === 'evacuated'
          ? 'Эвакуация'
          : 'Забег провален'
    const subtitle =
      resolution.outcome === 'cleared'
        ? 'Подземелье пройдено'
        : resolution.outcome === 'evacuated'
          ? 'Отряд выбрался после 9-го раунда'
          : 'Отряд потерян'

    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.82)
      .setInteractive()
    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 860, 780, L.color.surface2)
      .setStrokeStyle(3, resolution.outcome === 'failed' ? L.color.danger : L.color.gold)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 330, title, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(
          resolution.outcome === 'failed' ? L.color.danger : L.color.gold,
        ),
      })
      .setOrigin(0.5)
    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 286, subtitle, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)

    this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 226,
        `Золото: +${resolution.gold}`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(
            resolution.gold > 0 ? L.color.gold : L.color.mute,
          ),
        },
      )
      .setOrigin(0.5)
    this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 190,
        `Камни: +${resolution.stones} ◆`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(
            resolution.stones > 0 ? L.color.xp : L.color.mute,
          ),
        },
      )
      .setOrigin(0.5)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 136, 'Опыт отряда', {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      })
      .setOrigin(0.5)

    resolution.xp.forEach((delta, index) => {
      const color =
        delta.delta > 0
          ? L.color.success
          : delta.delta < 0
            ? L.color.danger
            : L.color.mute
      const sign = delta.delta > 0 ? '+' : ''
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 96 + index * 32,
          `${this.cardName(delta.cardId)}: ${sign}${delta.delta} XP`,
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(color),
          },
        )
        .setOrigin(0.5)
    })

    this.textButton(VIEW.W / 2 - 140, VIEW.H / 2 + 270, 260, 58, 'В коллекцию', 'collection', true)
    this.textButton(VIEW.W / 2 + 140, VIEW.H / 2 + 270, 260, 58, '→ Отряд', 'squad', false)
  }

  private textButton(
    x: number,
    y: number,
    width: number,
    height: number,
    label: string,
    scene: string,
    primary: boolean,
  ): void {
    const rect = this.add
      .rectangle(x, y, width, height, primary ? L.color.accent : L.color.surface)
      .setStrokeStyle(2, primary ? L.color.gold : L.color.line)
      .setInteractive({ useHandCursor: true })
    rect.on('pointerdown', () => this.scene.start(scene))

    this.add
      .text(x, y, label, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(primary ? L.color.ink : L.color.dim),
      })
      .setOrigin(0.5)
  }

  private runCardVm(run: MetaRun, card: MetaRun['dungeon']['cards'][number]): CardVM {
    const baseId = baseCardId(card.cardId)
    const definition = this.cards.find((entry) => entry.id === baseId)
    const owned = this.store.state.owned.find((entry) => entry.cardId === baseId)
    const progress = owned ? xpProgress(owned, this.cards) : null
    const span = progress ? Math.max(progress.nextFloor - progress.currentFloor, 1) : 1
    const traits =
      run.dungeon.playerTraits ?? bannerFactions(this.store.state.squad, this.cards)

    return {
      id: card.cardId,
      name: definition?.name ?? baseId,
      faction: card.faction,
      cls: card.cls,
      level: owned?.level ?? 1,
      atk: card.atk,
      hp: card.hp,
      maxHp: card.maxHp,
      xp: progress?.atMaxLevel
        ? 1
        : Math.max((progress?.xp ?? 0) - (progress?.currentFloor ?? 0), 0),
      xpMax: progress?.atMaxLevel ? 1 : span,
      artifact: run.dungeon.artifacts[0] ?? null,
      traitActive: traits.includes(card.faction),
    }
  }

  private enemyVm(config: DungeonEnemyConfig): CardVM {
    const card = this.cards.find((entry) => entry.id === config.cardId)
    if (!card) throw new Error(`unknown enemy card: ${config.cardId}`)

    const stats = card.levels[config.level - 1] ?? card.levels[0]
    return {
      id: card.id,
      name: card.name,
      faction: card.faction,
      cls: card.cls,
      level: config.level,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive: true,
    }
  }

  private cardName(cardId: string): string {
    return this.cards.find((card) => card.id === cardId)?.name ?? cardId
  }
}
