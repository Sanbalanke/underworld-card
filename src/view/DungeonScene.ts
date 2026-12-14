import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { loadCards } from '../engine/cards.ts'
import type { Side } from '../engine/combat.ts'
import {
  availableCardIds,
  canDeployCard,
  isEliminated,
  prepareDungeonRound,
  type DungeonRoundResult,
  type PreparedDungeonRound,
} from '../engine/dungeon.ts'
import {
  canEvacuate,
  dungeonArtifactId,
  dungeonBossFaction,
  enemyAt,
  enemyCombatant,
  finishRun,
  goldEarned,
  loadDungeonDefinitions,
  playMetaDungeonRound,
  roundGold,
  roundGoldBonus,
  roundStones,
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
import { xpFromHits } from '../engine/xp.ts'
import {
  bannerFactions,
  baseCardId,
  canEnterDungeon,
  squadRunCards,
} from '../engine/squad.ts'
import type { Card, CombatClass } from '../engine/types.ts'
import { cardName as localizedCardName, className, factionName, t } from '../i18n.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { addCampaignVictoryOverlay } from './campaignVictory.ts'
import { CombatRunner } from './combatRunner.ts'
import { runResultView } from './dungeonResults.ts'
import { EventFeed } from './eventFeed.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { addSceneNav } from './navBar.ts'
import {
  ARTIFACT_GLYPHS,
  colorToCss,
  defaultSpeed,
  formatEvent,
  matrixHints,
  otherSpeed,
  type SideNames,
} from './presentation.ts'
import { summarizeCombat } from './results.ts'
import { SCENES } from './routing.ts'
import {
  addSceneBackground,
  dungeonBackgroundName,
  preloadSceneBackground,
  type SceneBackgroundName,
} from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { addOutlineButton } from './uiButton.ts'

const CARD_SCALE = L.squadCardScale
const CARD_W = L.cardW * CARD_SCALE
const CARD_H = L.cardH * CARD_SCALE
const PANEL_X = VIEW.W - L.panelW - L.edge
const PANEL_MID = PANEL_X + L.panelW / 2
const ROSTER_COLUMNS = 4
const GRID_GAP = 36
const ROW_GAP = 104
const GRID_TOP = 180
const GRID_WIDTH = (ROSTER_COLUMNS + 1) * CARD_W + ROSTER_COLUMNS * GRID_GAP
const GAME_W = VIEW.W - L.panelW - L.edge * 2
const GRID_LEFT = L.edge + (GAME_W - GRID_WIDTH) / 2
const DUEL_SCALE = 0.9
const DUEL_RESULT_DELAY_MS = 500

interface DuelView {
  prepared: PreparedDungeonRound
  names: SideNames
  feed: EventFeed
  cards: Record<Side, CardView>
  log: Phaser.GameObjects.Text
  runner: CombatRunner
  highlights: Record<Side, Phaser.GameObjects.Rectangle>
}

/** Map the saved run's dungeon id to its optional background asset. */
function dungeonBackground(run: MetaRun | null): SceneBackgroundName {
  const id = run?.kind === 'dungeon' ? run.dungeonId : undefined
  return dungeonBackgroundName(id)
}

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
  private duel: DuelView | null = null
  private busy = false
  private bgName: SceneBackgroundName = 'dungeon1'

  constructor() {
    super(SCENES.dungeon)
  }

  init(): void {
    // Load the save once here: `preload` needs the run's dungeon id, and
    // `create` reuses the same MetaStore so a reset warning is not consumed twice.
    this.store = MetaStore.load()
    this.bgName = dungeonBackground(this.store.state.run)
  }

  preload(): void {
    preloadSceneBackground(this, this.bgName)
    preloadCardArt(this)
  }

  create(): void {
    this.cards = loadCards()
    this.definitions = loadDungeonDefinitions(this.cards)
    attachAutosaveIndicator(this, this.store)
    this.busy = false
    this.duel = null
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.duel?.runner.stop()
      this.duel = null
    })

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
    addSceneBackground(this, this.backgroundName())
    this.add
      .rectangle(
        PANEL_MID,
        VIEW.H / 2,
        L.panelW,
        VIEW.H,
        L.color.surface,
        L.background.panelAlpha,
      )
      .setStrokeStyle(2, L.color.line)
  }

  private backgroundName(): SceneBackgroundName {
    return dungeonBackground(this.run)
  }

  private buildHeader(title: string, subtitle: string): void {
    const titleText = this.add.text(L.margin, 28, title, {
      fontFamily: L.family.serif,
      fontSize: L.font.title,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })

    this.add.text(L.margin, 70, subtitle, {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
      shadow: TEXT_SHADOW,
    })

    // Keep the shared tab order in its usual spot, but slide it right when a
    // dungeon name is long enough to run into it.
    const navStartX = Math.max(L.margin + 200, L.margin + titleText.width + 48)
    addSceneNav(this, SCENES.dungeon, 38, navStartX)
  }

  private buildStart(): void {
    this.buildHeader(t('dungeonScene.title'), t('dungeonScene.subtitle'))

    if (!canEnterDungeon(this.store.state.squad, this.cards)) {
      this.add.text(L.margin, 140, t('dungeonScene.needCard'), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.warning),
        shadow: TEXT_SHADOW,
      })
      this.textButton(L.margin + 130, 190, 260, 56, t('dungeonScene.toSquad'), 'squad', true)
      return
    }

    this.add.text(L.margin, 130, t('dungeonScene.choose'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })

    this.definitions.forEach((definition, index) => {
      this.buildDungeonChoice(definition, index)
    })
  }

  private buildDungeonChoice(definition: DungeonDefinition, index: number): void {
    const width = 400
    const height = 320
    const gap = 30
    const total = this.definitions.length * width + (this.definitions.length - 1) * gap
    const startX = L.edge + (GAME_W - total) / 2
    const x = startX + index * (width + gap)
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

    this.add.text(x + 24, y + 22, t('dungeon.' + definition.id), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })
    this.add.text(
      x + 24,
      y + 58,
      t('dungeonScene.definitionLine', {
        rounds: definition.rounds.length,
        boss: localizedCardName(definition.boss.cardId, boss?.name ?? definition.boss.cardId),
      }),
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.dim),
        wordWrap: { width: width - 48, useAdvancedWrap: true },
      },
    )
    this.add.text(x + 24, y + 104, t('dungeonScene.enemyLevel', { level: maxLevel }), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.ink),
    })
    addOutlineButton(this, {
      x: x + 124,
      y: y + height - 48,
      width: 200,
      height: 48,
      label: t('dungeonScene.start'),
      primary: true,
      onClick: () => this.begin(definition),
    })
  }

  private begin(definition: DungeonDefinition): void {
    if (!canEnterDungeon(this.store.state.squad, this.cards)) return

    const runCards = squadRunCards(
      this.store.state.squad,
      this.store.state.owned,
      this.cards,
    )
    const run = startRun(runCards, definition.id, {
      artifacts: this.store.state.artifactsOwned,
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
    // Older saves predate the dungeon boss faction; patch it before a round is
    // prepared so enemy trait activation matches the current rules.
    if (run.dungeon.bossFaction === undefined) {
      run.dungeon.bossFaction = dungeonBossFaction(definition, this.cards)
    }

    const current = Math.min(run.dungeon.round, balance.dungeon.bossRound)
    const total = balance.dungeon.bossRound

    this.buildHeader(
      t('dungeon.' + definition.id),
      t('dungeonScene.roundLine', {
        current,
        total,
        rounds: definition.rounds.length,
      }),
    )

    this.buildRoster(run)
    this.buildEnemy(definition, run)
    this.buildSidebar(definition, run)
  }

  private buildRoster(run: MetaRun): void {
    const available = new Set(availableCardIds(run.dungeon))

    this.add.text(L.margin, 105, t('dungeonScene.squad'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
      shadow: TEXT_SHADOW,
    })
    this.add.text(L.margin, 133, t('dungeonScene.squadHint'), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
      shadow: TEXT_SHADOW,
    })

    const regular = run.dungeon.cards.filter((card) => !card.isBoss)
    const bosses = run.dungeon.cards.filter((card) => card.isBoss)
    const rows = Math.max(1, Math.ceil(regular.length / ROSTER_COLUMNS))

    regular.forEach((card, index) => {
      const column = index % ROSTER_COLUMNS
      const row = Math.floor(index / ROSTER_COLUMNS)
      const x = GRID_LEFT + column * (CARD_W + GRID_GAP)
      const y = GRID_TOP + row * (CARD_H + ROW_GAP)
      this.buildRosterCard(run, card, x, y, available)
    })

    // The boss sits in its own right-hand column, vertically centred between
    // the regular rows, mirroring the squad screen.
    const bossX = GRID_LEFT + ROSTER_COLUMNS * (CARD_W + GRID_GAP)
    const gridHeight = (rows - 1) * (CARD_H + ROW_GAP) + CARD_H
    const bossY = GRID_TOP + gridHeight / 2 - CARD_H / 2
    bosses.forEach((card) => this.buildRosterCard(run, card, bossX, bossY, available))
  }

  private buildRosterCard(
    run: MetaRun,
    card: MetaRun['dungeon']['cards'][number],
    x: number,
    y: number,
    available: ReadonlySet<string>,
  ): void {
    const view = new CardView(this, x, y, this.runCardVm(run, card), CARD_SCALE)
    const isAvailable = available.has(card.cardId)
    const eliminated = isEliminated(run.dungeon, card.cardId)
    const lockedBoss = card.isBoss && !isAvailable && !eliminated

    if (isAvailable) {
      const ring = this.add.graphics()
      ring.lineStyle(3, L.color.gold, 1)
      ring.strokeRoundedRect(x - 4, y - 4, CARD_W + 8, CARD_H + 8, 16)

      view
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.deploy(card.cardId))
    } else {
      this.add
        .rectangle(x, y, CARD_W, CARD_H, 0x000000, 0.55)
        .setOrigin(0, 0)
      if (lockedBoss) this.drawChains(x, y)
    }

    const badge = isAvailable
      ? { label: t('dungeonScene.toBattle'), color: L.color.success }
      : eliminated
        ? { label: t('dungeonScene.eliminated'), color: L.color.danger }
        : card.isBoss
          ? {
              label: t('dungeonScene.bossRoundOnly', {
                round: balance.dungeon.bossCardDeployRound,
              }),
              color: L.color.warning,
            }
          : { label: t('dungeonScene.rest'), color: L.color.mute }

    this.addBadge(x + CARD_W / 2, y + CARD_H + 10, badge.label, badge.color)
    this.buildMatrixHints(card.cls, x + CARD_W / 2, y + CARD_H + 42, CARD_W)
  }

  private drawChains(x: number, y: number): void {
    const g = this.add.graphics()
    g.lineStyle(5, L.color.mute, 0.9)
    g.beginPath()
    g.moveTo(x + 24, y + 56)
    g.lineTo(x + CARD_W - 24, y + CARD_H - 56)
    g.strokePath()
    g.beginPath()
    g.moveTo(x + CARD_W - 24, y + 56)
    g.lineTo(x + 24, y + CARD_H - 56)
    g.strokePath()

    const cx = x + CARD_W / 2
    const cy = y + CARD_H / 2
    g.fillStyle(L.color.gold, 1)
    g.fillRoundedRect(cx - 16, cy - 4, 32, 26, 5)
    g.lineStyle(4, L.color.gold, 1)
    g.strokeCircle(cx, cy - 10, 12)
  }

  private addBadge(cx: number, top: number, label: string, color: number): void {
    const text = this.add
      .text(0, 0, label, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(color),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(0.5)
    const width = Math.max(text.width + 24, 64)
    const bg = this.add
      .rectangle(0, 0, width, 24, color, 0.16)
      .setStrokeStyle(1.5, color, 0.8)
    this.add.container(cx, top + 12, [bg, text])
  }

  /**
   * Renders the two-line matrix summary under a card. The numbers come from
   * `balance.json` via `matrixHints`, never from a hard-coded table here.
   */
  private buildMatrixHints(
    cls: CombatClass,
    cx: number,
    top: number,
    width: number,
  ): number {
    if (cls === 'boss') {
      const neutral = this.add
        .text(cx, top, t('dungeonScene.neutral'), {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(L.color.mute),
          align: 'center',
          wordWrap: { width, useAdvancedWrap: true },
          shadow: TEXT_SHADOW,
        })
        .setOrigin(0.5, 0)
      return neutral.height
    }

    const hints = matrixHints(cls)
    const strong = hints.strong.map((entry) => className(entry)).join(', ') || '—'
    const weak = hints.weak.map((entry) => className(entry)).join(', ') || '—'

    const strongText = this.add
      .text(cx, top, t('dungeonScene.strong', { classes: strong }), {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.matrixStrong),
        align: 'center',
        wordWrap: { width, useAdvancedWrap: true },
        shadow: TEXT_SHADOW,
      })
      .setOrigin(0.5, 0)
    const weakText = this.add
      .text(cx, top + strongText.height + 2, t('dungeonScene.weak', { classes: weak }), {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(L.color.matrixWeak),
        align: 'center',
        wordWrap: { width, useAdvancedWrap: true },
        shadow: TEXT_SHADOW,
      })
      .setOrigin(0.5, 0)

    return strongText.height + 2 + weakText.height
  }

  private buildEnemy(definition: DungeonDefinition, run: MetaRun): void {
    const config = enemyAt(definition, run.dungeon.round)

    this.add.text(PANEL_X + L.margin, 105, t('dungeonScene.nextEnemy'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })

    if (!config) {
      this.add.text(PANEL_X + L.margin, 146, t('dungeonScene.roundsOver'), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.mute),
      })
      return
    }

    const card = this.cards.find((entry) => entry.id === config.cardId)
    if (!card) return

    const bossFaction = dungeonBossFaction(definition, this.cards)
    const traitActive = bossFaction !== null && card.faction === bossFaction
    const x = PANEL_X + (L.panelW - CARD_W) / 2
    new CardView(this, x, 146, this.enemyVm(config, traitActive), CARD_SCALE)

    const hintsTop = 146 + CARD_H + 12
    const hintsHeight = this.buildMatrixHints(card.cls, PANEL_MID, hintsTop, CARD_W)
    const infoTop = hintsTop + hintsHeight + 12
    const isBoss = run.dungeon.round === balance.dungeon.bossRound

    this.add
      .text(PANEL_MID, infoTop, t('dungeonScene.enemyIdentity', {
        name: localizedCardName(card.id, card.name),
        level: config.level,
      }), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(isBoss ? L.color.danger : L.color.dim),
      })
      .setOrigin(0.5)
    this.add
      .text(
        PANEL_MID,
        infoTop + 22,
        isBoss
          ? t('dungeonScene.bossIdentity', {
              faction: factionName(card.faction),
              cls: className(card.cls),
            })
          : `${factionName(card.faction)} · ${className(card.cls)}`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(isBoss ? L.color.danger : L.color.mute),
        },
      )
      .setOrigin(0.5)
    this.add
      .text(
        PANEL_MID,
        infoTop + 44,
        traitActive ? t('dungeonScene.traitActive') : t('dungeonScene.traitInactive'),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(traitActive ? L.color.success : L.color.mute),
        },
      )
      .setOrigin(0.5)
  }

  private buildSidebar(definition: DungeonDefinition, run: MetaRun): void {
    const roundsPlayed = run.dungeon.results.length
    const nextRound = Math.min(run.dungeon.round, balance.dungeon.bossRound)
    const currentGold = goldEarned(run)
    const currentStones = stonesEarned(run, 'evacuated')
    const nextGoldBonus = roundGoldBonus(nextRound)
    const nextStones = roundStones(nextRound)
    const textX = PANEL_X + L.margin

    this.add.text(textX, 580, t('dungeonScene.run'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    this.add.text(textX, 614, t('dungeonScene.roundsPlayed', { rounds: roundsPlayed }), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
    })
    this.add.text(textX, 640, t('dungeonScene.goldRun', { gold: currentGold }), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.gold),
    })
    this.add.text(textX, 666, t('dungeonScene.stonesRun', { stones: currentStones }), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.xp),
    })

    const milestoneLabel = this.add.text(textX, 692, t('dungeonScene.milestones'), {
      fontFamily: L.family.sans,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
    })
    balance.economy.dungeonStoneRounds.forEach((round, index) => {
      const passed = run.dungeon.results.some(
        (result) => result.round === round && result.winner === 'player',
      )
      const upcoming = round >= nextRound && !passed
      this.add.text(
        textX + milestoneLabel.width + 12 + index * 52,
        692,
        `${round} ◆`,
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(
            passed ? L.color.xp : upcoming ? L.color.gold : L.color.mute,
          ),
        },
      )
    })

    const rewardText = t('dungeonScene.rewardRound', {
      gold: roundGold(run.dungeon.seed, nextRound),
    })
    this.add.text(
      textX,
      716,
      nextGoldBonus > 0
        ? t('dungeonScene.rewardBoss', { base: rewardText, bonus: nextGoldBonus })
        : rewardText,
      {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(nextGoldBonus > 0 ? L.color.gold : L.color.dim),
        wordWrap: { width: L.panelW - L.margin * 2, useAdvancedWrap: true },
      },
    )
    if (nextStones > 0) {
      this.add.text(textX, 738, t('dungeonScene.roundBonus', { stones: nextStones }), {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(L.color.xp),
      })
    }
    this.add.text(textX, 762, t('dungeon.' + definition.id), {
      fontFamily: L.family.sans,
      fontSize: L.font.tiny,
      color: colorToCss(L.color.mute),
    })

    const evacuate = canEvacuate(run)
    addOutlineButton(this, {
      x: PANEL_MID,
      y: VIEW.H - 80,
      width: L.panelW - L.margin * 2,
      height: 58,
      label: evacuate
        ? t('dungeonScene.evacuate')
        : t('dungeonScene.evacuateAfter'),
      enabled: evacuate,
      primary: false,
      tone: evacuate ? L.color.warning : L.color.mute,
      fontSize: L.font.h2,
      onClick: () => this.finish('evacuated'),
    })
  }

  private deploy(cardId: string): void {
    if (!this.run || this.busy) return
    if (!canDeployCard(this.run.dungeon, cardId)) return

    const definition = runDungeon(this.run)
    const config = enemyAt(definition, this.run.dungeon.round)
    if (!config) return

    this.busy = true
    const enemy = enemyCombatant(config, this.cards)
    const prepared = prepareDungeonRound(this.run.dungeon, cardId, enemy)
    const enemyCard = this.cards.find((entry) => entry.id === config.cardId)

    this.playDuel(prepared, {
      player: this.cardName(cardId),
      enemy: localizedCardName(config.cardId, enemyCard?.name ?? config.cardId),
    })
  }

  /**
   * Animated duel overlay. The engine state was prepared before the click, so
   * the runner plays exactly the combat that will be committed afterwards.
   */
  private playDuel(prepared: PreparedDungeonRound, names: SideNames): void {
    const feed = new EventFeed(names, 8)
    const round = this.run?.dungeon.round ?? prepared.combat.tick

    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.82)
      .setInteractive()
    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 1500, 860, L.color.surface)
      .setStrokeStyle(3, L.color.line)

    this.add
      .text(VIEW.W / 2, 158, t('dungeonScene.duelRound', { round }), {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)

    const initiative = prepared.combat.events.find(
      (event) => event.type === 'initiative',
    )
    if (initiative) {
      this.add
        .text(VIEW.W / 2, 198, formatEvent(initiative, names), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0.5)
    }

    const cardY = 240
    const playerX = VIEW.W / 2 - 140 - L.cardW * DUEL_SCALE
    const enemyX = VIEW.W / 2 + 140
    const centerY = cardY + (L.cardH * DUEL_SCALE) / 2
    const highlightWidth = L.cardW * DUEL_SCALE + 16
    const highlightHeight = L.cardH * DUEL_SCALE + 16
    const highlights: Record<Side, Phaser.GameObjects.Rectangle> = {
      player: this.add
        .rectangle(
          playerX + (L.cardW * DUEL_SCALE) / 2,
          centerY,
          highlightWidth,
          highlightHeight,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0),
      enemy: this.add
        .rectangle(
          enemyX + (L.cardW * DUEL_SCALE) / 2,
          centerY,
          highlightWidth,
          highlightHeight,
          L.color.gold,
          0,
        )
        .setStrokeStyle(4, L.color.gold, 0),
    }

    const playerCard = new CardView(
      this,
      playerX,
      cardY,
      this.duelVm(prepared, names, 'player'),
      DUEL_SCALE,
    )
    const enemyCard = new CardView(
      this,
      enemyX,
      cardY,
      this.duelVm(prepared, names, 'enemy'),
      DUEL_SCALE,
    )

    this.add
      .text(VIEW.W / 2, cardY + (L.cardH * DUEL_SCALE) / 2, 'VS', {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.mute),
      })
      .setOrigin(0.5)

    this.add
      .rectangle(VIEW.W / 2, 820, 1200, 190, L.color.surface2)
      .setStrokeStyle(2, L.color.line)
    this.add.text(VIEW.W / 2 - 580, 742, t('dungeonScene.battleLog'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.ink),
    })
    const log = this.add.text(VIEW.W / 2 - 580, 775, '', {
      fontFamily: L.family.mono,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
      lineSpacing: 3,
      wordWrap: { width: 1160, useAdvancedWrap: true },
    })

    const speedButton = addOutlineButton(this, {
      x: VIEW.W / 2 + 560,
      y: 158,
      width: 220,
      height: 48,
      label: t('dungeonScene.speedLabel', { speed: 1 }),
      onClick: () => {
        const runner = this.duel?.runner
        if (!runner) return
        runner.setSpeed(otherSpeed(runner.currentSpeed))
        speedButton.setLabel(t('dungeonScene.speedLabel', { speed: runner.currentSpeed }))
      },
    })

    const runner = new CombatRunner(prepared.combat, {
      tickMs: balance.combat.tickMs,
      speed: defaultSpeed(),
      onTick: () => this.refreshDuel(),
      onFinish: () => this.finishDuel(),
    })

    this.duel = {
      prepared,
      names,
      feed,
      cards: { player: playerCard, enemy: enemyCard },
      log,
      runner,
      highlights,
    }

    this.refreshDuel()
    runner.start()
  }

  private refreshDuel(): void {
    const duel = this.duel
    if (!duel) return

    const update = duel.feed.drain(duel.prepared.combat.events)
    if (update.added.length > 0) duel.log.setText(update.lines.join('\n'))

    duel.cards.player.refresh(this.duelVm(duel.prepared, duel.names, 'player'))
    duel.cards.enemy.refresh(this.duelVm(duel.prepared, duel.names, 'enemy'))

    const combat = duel.prepared.combat
    for (const side of ['player', 'enemy'] as const) {
      const active = !combat.winner && combat.turn === side
      duel.highlights[side].setFillStyle(L.color.gold, active ? 0.1 : 0)
      duel.highlights[side].setStrokeStyle(4, L.color.gold, active ? 1 : 0)
    }
  }

  private finishDuel(): void {
    const duel = this.duel
    if (!duel || !this.run) return

    duel.runner.stop()
    this.time.delayedCall(DUEL_RESULT_DELAY_MS, () => {
      if (!this.run || this.duel !== duel) return

      const result = playMetaDungeonRound(
        this.store,
        this.run,
        duel.prepared.cardId,
        duel.prepared.enemy,
        duel.prepared,
      )
      this.showRoundResult(duel, result)
    })
  }

  private showRoundResult(duel: DuelView, result: DungeonRoundResult): void {
    const summary = summarizeCombat(duel.prepared.combat, duel.names)
    if (!summary) return

    const win = result.winner === 'player'
    const reward = win && this.run ? roundGold(this.run.dungeon.seed, result.round) : 0
    const bossGold = win ? roundGoldBonus(result.round) : 0
    const stones = win ? roundStones(result.round) : 0

    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.82)
      .setInteractive()
    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 900, 620, L.color.surface2)
      .setStrokeStyle(3, win ? L.color.success : L.color.danger)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 240, win ? t('dungeonScene.win') : t('dungeonScene.lose'), {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(win ? L.color.success : L.color.danger),
      })
      .setOrigin(0.5)
    this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 196,
        t('dungeonScene.roundHp', {
          round: result.round,
          name: duel.names.player,
          before: result.hpBefore,
          after: result.hpAfter,
        }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.dim),
        },
      )
      .setOrigin(0.5)

    this.add
      .text(
        VIEW.W / 2,
        VIEW.H / 2 - 146,
        t('dungeonScene.ticksHits', {
          ticks: summary.ticks,
          hits: result.stats.hits,
          xp: xpFromHits(result.stats.hits),
        }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.dim),
        },
      )
      .setOrigin(0.5)

    summary.rows.forEach((row, index) => {
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 96 + index * 40,
          t('dungeonScene.statsRow', {
            name: row.name,
            dealt: row.dealt,
            effective: row.effective,
            taken: row.taken,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.ink),
          },
        )
        .setOrigin(0.5)
    })

    if (win) {
      const goldText =
        bossGold > 0
          ? t('dungeonScene.goldBoss', { gold: reward, bonus: bossGold })
          : t('dungeonScene.gold', { gold: reward })
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 + 12, goldText, {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0.5)
      if (stones > 0) {
        this.add
          .text(VIEW.W / 2, VIEW.H / 2 + 38, t('dungeonScene.stones', { stones }), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.xp),
          })
          .setOrigin(0.5)
      }
    } else {
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 + 12, t('dungeonScene.lootLost'), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.danger),
        })
        .setOrigin(0.5)
    }

    const bossDrop =
      win && this.run && result.round === balance.dungeon.bossRound
        ? dungeonArtifactId(this.run.dungeonId ?? '')
        : null

    if (bossDrop) {
      const alreadyOwned = this.store.state.artifactsOwned.includes(bossDrop)
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2 + 104, 560, 88, L.color.surface)
        .setStrokeStyle(2, L.color.gold)
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 + 86,
          `${ARTIFACT_GLYPHS[bossDrop]} ${t('common.artifact', {
            name: t('artifact.' + bossDrop),
          })}`,
          {
            fontFamily: L.family.sans,
            fontSize: L.font.body,
            color: colorToCss(L.color.gold),
          },
        )
        .setOrigin(0.5)
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 + 116,
          alreadyOwned ? t('common.alreadyOwned') : t('common.addedToCollection'),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(alreadyOwned ? L.color.dim : L.color.success),
          },
        )
        .setOrigin(0.5)
    }

    addOutlineButton(this, {
      x: VIEW.W / 2,
      y: VIEW.H / 2 + 200,
      width: 260,
      height: 58,
      label: t('dungeonScene.next'),
      primary: true,
      onClick: () => {
        this.duel = null
        this.busy = false
        this.scene.restart()
      },
    })
  }

  private duelVm(
    prepared: PreparedDungeonRound,
    names: SideNames,
    side: Side,
  ): CardVM {
    const combatant = prepared.combat[side]
    return {
      id: combatant.cardId,
      name: names[side],
      faction: combatant.faction,
      cls: combatant.cls,
      level: combatant.level ?? 1,
      atk: combatant.atk,
      hp: combatant.hp,
      maxHp: combatant.maxHp,
      dmg: combatant.dmg,
      speed: combatant.speed,
      xp: 0,
      xpMax: 1,
      artifact: side === 'player' ? (this.run?.dungeon.artifacts[0] ?? null) : null,
      traitActive: prepared.combat.traits[side].length > 0,
    }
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
    if (this.store.state.campaignWon) {
      this.store.decide((state) => {
        state.campaignWon = false
      })
      this.showCampaignVictory(resolution)
      return
    }

    const view = runResultView(resolution.outcome)

    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.82)
      .setInteractive()
    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 860, 780, L.color.surface2)
      .setStrokeStyle(3, resolution.outcome === 'failed' ? L.color.danger : L.color.gold)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 330, view.title, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(
          resolution.outcome === 'failed' ? L.color.danger : L.color.gold,
        ),
      })
      .setOrigin(0.5)
    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 286, view.subtitle, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)

    if (resolution.outcome === 'failed') {
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 208, t('dungeonScene.lootLost'), {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(L.color.danger),
        })
        .setOrigin(0.5)
    } else {
      this.add
        .text(
          VIEW.W / 2,
          VIEW.H / 2 - 226,
          t('dungeonScene.goldDelta', {
            sign: resolution.gold > 0 ? '+' : '',
            gold: resolution.gold,
          }),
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
          t('dungeonScene.stonesDelta', {
            sign: resolution.stones > 0 ? '+' : '',
            stones: resolution.stones,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.h2,
            color: colorToCss(
              resolution.stones > 0 ? L.color.xp : L.color.mute,
            ),
          },
        )
        .setOrigin(0.5)
    }

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 136, t('dungeonScene.xpTitle'), {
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
          t('dungeonScene.xpLine', {
            name: this.cardName(delta.cardId),
            hitXp: delta.hitXp,
            bonus: delta.outcomeBonus,
            sign,
            delta: delta.delta,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(color),
          },
        )
        .setOrigin(0.5)
    })

    view.actions.forEach((action, index) => {
      const offset = (index - (view.actions.length - 1) / 2) * 280
      this.textButton(
        VIEW.W / 2 + offset,
        VIEW.H / 2 + 270,
        260,
        58,
        action.label,
        action.scene,
        action.primary,
        action.reset,
      )
    })
  }

  private showCampaignVictory(resolution: RunResolution): void {
    addCampaignVictoryOverlay(
      this,
      this.store.state,
      { gold: resolution.gold, stones: resolution.stones },
      {
        menu: () => this.scene.start(SCENES.menu),
        collection: () => this.scene.start(SCENES.collection),
      },
    )
  }

  private textButton(
    x: number,
    y: number,
    width: number,
    height: number,
    label: string,
    scene: string,
    primary: boolean,
    reset = false,
  ): void {
    addOutlineButton(this, {
      x,
      y,
      width,
      height,
      label,
      primary,
      enabled: true,
      onClick: () => {
        if (reset) this.store.newGame()
        this.scene.start(scene)
      },
    })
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
      name: localizedCardName(card.cardId, definition?.name ?? baseId),
      faction: card.faction,
      cls: card.cls,
      level: owned?.level ?? 1,
      atk: card.atk,
      hp: card.hp,
      maxHp: card.maxHp,
      dmg: card.dmg,
      speed: card.speed,
      xp: progress?.atMaxLevel
        ? 1
        : Math.max((progress?.xp ?? 0) - (progress?.currentFloor ?? 0), 0),
      xpMax: progress?.atMaxLevel ? 1 : span,
      artifact: run.dungeon.artifacts[0] ?? null,
      traitActive: traits.includes(card.faction),
    }
  }

  private enemyVm(config: DungeonEnemyConfig, traitActive: boolean): CardVM {
    const card = this.cards.find((entry) => entry.id === config.cardId)
    if (!card) throw new Error(`unknown enemy card: ${config.cardId}`)

    const stats = card.levels[config.level - 1] ?? card.levels[0]
    return {
      id: card.id,
      name: localizedCardName(card.id, card.name),
      faction: card.faction,
      cls: card.cls,
      level: config.level,
      atk: stats.atk,
      hp: stats.hp,
      maxHp: stats.hp,
      dmg: stats.dmg,
      speed: stats.speed,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive,
    }
  }

  private cardName(cardId: string): string {
    const direct = this.cards.find((card) => card.id === cardId)
    if (direct) return localizedCardName(direct.id, direct.name)

    const base = this.cards.find((card) => card.id === baseCardId(cardId))
    return localizedCardName(baseCardId(cardId), base?.name ?? cardId)
  }
}
