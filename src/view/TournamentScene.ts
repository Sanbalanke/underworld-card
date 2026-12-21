import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { loadCards } from '../engine/cards.ts'
import type { Combatant } from '../engine/combat.ts'
import {
  advanceDiceRound,
  canConfirm,
  resolveRound,
  type DiceCombatState,
} from '../engine/diceCombat.ts'
import {
  MetaStore,
  type MetaRun,
  type MetaTournamentDuelState,
  type MetaTournamentRelayState,
} from '../engine/meta.ts'
import {
  canStartTournament,
  commitTournamentRound,
  ensureTournamentRelay,
  isTournamentRun,
  settleTournamentRelay,
  startTournament,
  swapTournamentCard,
  tournamentBet,
  tournamentRounds,
  type ActiveTournamentRun,
  type TournamentResolution,
  type TournamentSwapKind,
} from '../engine/tournamentMeta.ts'
import { finishRelayDuel } from '../engine/relay.ts'
import { baseCardId } from '../engine/squad.ts'
import type { Card, Faction } from '../engine/types.ts'
import { cardName as localizedCardName, factionName, t } from '../i18n.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { addAudioToggle } from './audioToggle.ts'
import { DiceDuelView } from './DiceDuelView.ts'
import { animateDiceRound } from './diceRunner.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { addLocaleToggle } from './localeToggle.ts'
import { addSceneNav } from './navBar.ts'
import {
  FACTION_COLORS,
  colorToCss,
  defaultSpeed,
  otherSpeed,
  type SideNames,
} from './presentation.ts'
import { SCENES } from './routing.ts'
import { addSceneBackground, preloadSceneBackground } from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { audio } from './audio.ts'
import {
  beginScene,
  markOverlay,
  restartScene,
  revealLayer,
  revealNewChildren,
  startScene,
} from './transitions.ts'
import { addOutlineButton } from './uiButton.ts'

const CARD_SCALE = 0.62
const CARD_W = L.cardW * CARD_SCALE
const CARD_H = L.cardH * CARD_SCALE
const CARD_GAP = 24
const CARD_TOP = 230

const PANEL_W = 1640
const PANEL_H = 900
const PANEL_CENTER_X = VIEW.W / 2
const PANEL_CENTER_Y = VIEW.H / 2 + 24
const PANEL_LEFT = PANEL_CENTER_X - PANEL_W / 2
const PANEL_RIGHT = PANEL_CENTER_X + PANEL_W / 2
const PANEL_TOP = PANEL_CENTER_Y - PANEL_H / 2
const CONTENT_LEFT = PANEL_LEFT + L.panelPad
const CONTENT_WIDTH = PANEL_W - L.panelPad * 2
const LEFT_HALF_CENTER = (PANEL_LEFT + PANEL_CENTER_X) / 2
const RIGHT_HALF_CENTER = (PANEL_CENTER_X + PANEL_RIGHT) / 2

/** Swap control sits to the left of the help/speed buttons in the duel header. */
const SWAP_BUTTON_X = 1340
const SWAP_BUTTON_Y = L.headerCenterY
const SWAP_BUTTON_W = 150
const SWAP_BUTTON_H = L.headerBtnH

const FACTIONS: readonly Faction[] = ['light', 'darkness', 'horde', 'demon']

interface BattleView {
  layer: Phaser.GameObjects.Container
  screen: DiceDuelView
  state: DiceCombatState
  names: SideNames
  relay: MetaTournamentRelayState
  current: MetaTournamentDuelState
  speed: number
  locked: boolean
  timers: Phaser.Time.TimerEvent[]
  swapButton: ReturnType<typeof addOutlineButton>
  swapModal: Phaser.GameObjects.Container | null
  swapModalCleanup: (() => void) | null
}

/**
 * Tournament meta view. Rentals, pot, swaps and round resolution live in
 * `tournamentMeta.ts`; this scene only renders the saved run and forwards
 * decisions through `MetaStore`, which autosaves after every step. Tournament
 * duels run through the shared dice combat (CBT-01..05), not `CombatRunner`.
 */
export class TournamentScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []
  private run: MetaRun | null = null
  private factionChoice: Faction = 'light'
  private speed = defaultSpeed()
  private busy = false
  private battle: BattleView | null = null

  constructor() {
    super(SCENES.tournament)
  }

  preload(): void {
    preloadSceneBackground(this, 'tournament')
    preloadCardArt(this)
  }

  create(): void {
    beginScene(this)
    this.store = MetaStore.load()
    attachAutosaveIndicator(this, this.store)
    this.cards = loadCards()
    this.busy = false
    this.battle = null
    this.run = isTournamentRun(this.store.state.run) ? this.store.state.run : null

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.destroyBattle()
    })

    this.buildBackground()

    const run = this.run
    if (!run || !isTournamentRun(run)) {
      this.buildStart()
      return
    }

    if (run.tournament.finished) {
      this.buildResults(run)
      return
    }

    if (run.tournament.relay !== undefined) {
      // Resumed battle: keep the shared header toggles reachable even though
      // the round panel is replaced by the dice duel overlay.
      addAudioToggle(this)
      addLocaleToggle(this)
      const relay = settleTournamentRelay(run, { seed: run.seed })
      this.store.recordRound(run)
      if (relay.winner !== null) {
        this.resolveRound(run, relay)
        return
      }
      this.showBattle(run, relay)
      return
    }

    this.buildRound(run)
  }

  private buildBackground(): void {
    addSceneBackground(this, 'tournament')
    this.add
      .rectangle(
        PANEL_CENTER_X,
        PANEL_CENTER_Y,
        PANEL_W,
        PANEL_H,
        L.color.surface,
        L.background.panelAlpha,
      )
      .setStrokeStyle(2, L.color.line)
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

    const navStartX = Math.max(L.margin + 200, L.margin + titleText.width + 48)
    addSceneNav(this, SCENES.tournament, 38, navStartX)

    this.add
      .text(VIEW.W - L.margin - 110, 28, t('common.gold', { gold: this.store.state.gold }), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.gold),
        shadow: TEXT_SHADOW,
      })
      .setOrigin(1, 0)
  }

  private buildStart(): void {
    const bet = tournamentBet()
    const rounds = tournamentRounds()

    this.buildHeader(
      t('tournament.title'),
      t('tournament.subtitle', { rounds, bet }),
    )

    this.add.text(CONTENT_LEFT, 150, t('tournament.bankRules'), {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })

    const rules = [
      t('tournament.rented'),
      t('tournament.roundsLine', {
        rounds: balance.tournament.roundSizes.join(' / '),
        levels: balance.tournament.borrowedLevelsByRound.join(' / '),
      }),
      t('tournament.bankBet', { bet }),
      t('tournament.bankWin', {
        bonus: balance.economy.tournamentWinBonus,
        refund: balance.economy.tournamentSwapRefundPercent,
      }),
      t('tournament.swapsLine', {
        random: balance.economy.swapRandomCost,
        faction: balance.economy.swapFactionCost,
      }),
    ]

    rules.forEach((line, index) => {
      this.add.text(CONTENT_LEFT, 200 + index * 44, `· ${line}`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.ink),
        wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
      })
    })

    this.add.text(CONTENT_LEFT, 500, t('tournament.bankNow', { pot: 0 }), {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.dim),
      wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
    })
    this.add.text(CONTENT_LEFT, 536, t('tournament.betAndGold', { bet, gold: this.store.state.gold }), {
      fontFamily: L.family.sans,
      fontSize: L.font.h2,
      color: colorToCss(
        canStartTournament(this.store.state) ? L.color.success : L.color.warning,
      ),
      wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
    })

    const message = this.add
      .text(PANEL_CENTER_X, 860, '', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.warning),
      })
      .setOrigin(0.5)

    this.button(PANEL_CENTER_X, 790, 460, 70, t('tournament.start'), () => {
      const result = startTournament(this.store)
      if (!result.ok) {
        message.setText(t('tournament.needBet', { bet, gold: this.store.state.gold }))
        return
      }
      audio.play('deploy')
      restartScene(this)
    }, true, canStartTournament(this.store.state))

    if (!canStartTournament(this.store.state)) {
      message.setText(t('tournament.needBet', { bet, gold: this.store.state.gold }))
    }
  }

  private swapsLeft(run: ActiveTournamentRun): { random: number; faction: number } {
    return {
      random: Math.max(
        0,
        balance.tournament.swapsPerRound.random - run.tournament.swaps.random,
      ),
      faction: Math.max(
        0,
        balance.tournament.swapsPerRound.faction - run.tournament.swaps.faction,
      ),
    }
  }

  private headerLine(run: ActiveTournamentRun): string {
    const left = this.swapsLeft(run)
    return t('tournament.battleLine', {
      pot: run.tournament.pot,
      bet: tournamentBet(),
      random: left.random,
      faction: left.faction,
    })
  }

  private buildRound(run: ActiveTournamentRun): void {
    const tournament = run.tournament
    const total = tournamentRounds()

    this.buildHeader(
      t('tournament.roundHeader', { round: run.round, total }),
      this.headerLine(run),
    )

    this.add
      .text(CONTENT_LEFT, PANEL_TOP + 18, t('tournament.rentedShort'), {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
        wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
      })

    this.add
      .text(
        LEFT_HALF_CENTER,
        170,
        t('tournament.yourLine', {
          level: balance.tournament.borrowedLevelsByRound[run.round - 1] ?? 1,
        }),
        {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.gold),
          align: 'center',
          wordWrap: { width: PANEL_W / 2 - L.panelPad, useAdvancedWrap: true },
        },
      )
      .setOrigin(0.5, 0)

    this.add
      .text(RIGHT_HALF_CENTER, 170, t('tournament.enemyLine'), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.danger),
        align: 'center',
        wordWrap: { width: PANEL_W / 2 - L.panelPad, useAdvancedWrap: true },
      })
      .setOrigin(0.5, 0)

    const playerStart = this.lineStart(LEFT_HALF_CENTER, run.dungeon.cards.length)
    run.dungeon.cards.forEach((card, index) => {
      new CardView(
        this,
        playerStart + index * (CARD_W + CARD_GAP),
        CARD_TOP,
        this.rentedVm(card),
        CARD_SCALE,
      )
    })

    const enemyStart = this.lineStart(RIGHT_HALF_CENTER, tournament.enemyLine.length)
    tournament.enemyLine.forEach((card, index) => {
      new CardView(
        this,
        enemyStart + index * (CARD_W + CARD_GAP),
        CARD_TOP,
        this.rentedVm(card),
        CARD_SCALE,
      )
    })

    this.add
      .text(PANEL_CENTER_X, CARD_TOP + CARD_H / 2, 'VS', {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(L.color.mute),
      })
      .setOrigin(0.5)

    this.buildSwaps(run)

    this.add
      .text(PANEL_CENTER_X, 864, t('tournament.potLine', { pot: tournament.pot }), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)

    this.button(PANEL_CENTER_X, 930, 460, 72, t('tournament.toBattle'), () => this.beginBattle(), true)
  }

  private lineStart(centerX: number, count: number): number {
    const width = count * CARD_W + Math.max(count - 1, 0) * CARD_GAP
    return centerX - width / 2
  }

  private buildSwaps(run: ActiveTournamentRun): void {
    const tournament = run.tournament
    const randomLimit = balance.tournament.swapsPerRound.random
    const factionLimit = balance.tournament.swapsPerRound.faction

    this.add
      .text(PANEL_CENTER_X, 556, t('tournament.swaps'), {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      })
      .setOrigin(0.5)

    this.add
      .text(
        PANEL_CENTER_X,
        588,
        t('tournament.swapsHint', {
          random: balance.economy.swapRandomCost,
          faction: balance.economy.swapFactionCost,
        }),
        {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.dim),
          align: 'center',
          wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
        },
      )
      .setOrigin(0.5, 0)

    this.swapButton(
      'random',
      PANEL_CENTER_X - 180,
      660,
      t('tournament.swapRandom', { cost: balance.economy.swapRandomCost }),
      randomLimit - tournament.swaps.random,
      balance.economy.swapRandomCost,
    )
    this.swapButton(
      'faction',
      PANEL_CENTER_X + 180,
      660,
      t('tournament.swapFaction', { cost: balance.economy.swapFactionCost }),
      factionLimit - tournament.swaps.faction,
      balance.economy.swapFactionCost,
    )

    const footer = this.add
      .text(PANEL_CENTER_X, 800, '', {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(FACTION_COLORS[this.factionChoice]),
      })
      .setOrigin(0.5)

    const chips: Array<{
      faction: Faction
      rect: Phaser.GameObjects.Rectangle
      label: Phaser.GameObjects.Text
    }> = []

    const paint = (): void => {
      for (const chip of chips) {
        const selected = chip.faction === this.factionChoice
        chip.rect.setFillStyle(selected ? L.color.overlay : L.color.surface2)
        chip.rect.setStrokeStyle(
          2,
          selected ? FACTION_COLORS[chip.faction] : L.color.line,
        )
        chip.label.setColor(colorToCss(selected ? L.color.ink : L.color.dim))
      }

      footer
        .setText(t('tournament.factionChoice', { faction: factionName(this.factionChoice) }))
        .setColor(colorToCss(FACTION_COLORS[this.factionChoice]))
    }

    FACTIONS.forEach((faction, index) => {
      const x = PANEL_CENTER_X - 270 + index * 180
      const rect = this.add
        .rectangle(
          x,
          748,
          160,
          44,
          faction === this.factionChoice ? L.color.overlay : L.color.surface2,
        )
        .setStrokeStyle(2, L.color.line)
        .setInteractive({ useHandCursor: true })
      rect.on('pointerdown', () => {
        this.factionChoice = faction
        paint()
      })

      const label = this.add
        .text(x, 748, factionName(faction), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.dim),
        })
        .setOrigin(0.5)

      chips.push({ faction, rect, label })
    })

    paint()
  }

  private swapButton(
    kind: TournamentSwapKind,
    x: number,
    y: number,
    label: string,
    left: number,
    cost: number,
  ): void {
    const run = this.run
    if (!isTournamentRun(run)) return

    const affordable = this.store.state.gold >= cost
    const available = left > 0 && affordable && !run.tournament.finished && !this.busy

    this.button(x, y, 320, 60, label, () => this.doSwap(kind), false, available)

    const note =
      left <= 0
        ? t('tournament.limitReached')
        : !affordable
          ? t('tournament.notEnoughGold', { cost })
          : t('tournament.left', { left })

    this.add
      .text(x, y + 42, note, {
        fontFamily: L.family.sans,
        fontSize: L.font.tiny,
        color: colorToCss(left <= 0 || !affordable ? L.color.mute : L.color.success),
      })
      .setOrigin(0.5)
  }

  private doSwap(kind: TournamentSwapKind): void {
    if (!this.run || !isTournamentRun(this.run) || this.busy) return

    const result = swapTournamentCard(
      this.store,
      this.run,
      kind,
      this.factionChoice,
    )

    if (!result.ok) return
    audio.play('press')
    restartScene(this)
  }

  private beginBattle(): void {
    if (!this.run || !isTournamentRun(this.run) || this.busy || this.battle) return

    this.busy = true
    audio.play('deploy')
    const relay = ensureTournamentRelay(this.run, { seed: this.run.seed })
    this.store.recordRound(this.run)
    if (relay.winner !== null) {
      this.busy = false
      this.resolveRound(this.run, relay)
      return
    }
    this.showBattle(this.run, relay)
  }

  private duelCount(run: ActiveTournamentRun): number {
    return run.dungeon.cards.length + run.tournament.enemyLine.length - 1
  }

  private showBattle(run: ActiveTournamentRun, relay: MetaTournamentRelayState): void {
    const current = relay.current
    if (!current) {
      if (relay.winner !== null) {
        this.resolveRound(run, relay)
        return
      }
      return
    }
    this.destroyBattle()

    const state = current.dice
    const names: SideNames = {
      player: this.cardName(state.player.cardId),
      enemy: this.cardName(state.enemy.cardId),
    }
    const layer = this.add.container(0, 0).setDepth(100)
    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.82)
        .setInteractive(),
    )

    const battle: BattleView = {
      layer,
      screen: null as unknown as DiceDuelView,
      state,
      names,
      relay,
      current,
      speed: this.speed,
      locked: false,
      timers: [],
      swapButton: null as unknown as ReturnType<typeof addOutlineButton>,
      swapModal: null,
      swapModalCleanup: null,
    }

    const left = this.swapsLeft(run)
    const screen = new DiceDuelView(this, {
      layer,
      state,
      nodeType: 'enemy',
      column: run.round,
      names,
      playerVm: (hpOverride) => this.duelVm(battle.state.player, battle.names.player, hpOverride),
      enemyVm: (hpOverride) => this.duelVm(battle.state.enemy, battle.names.enemy, hpOverride),
      speed: battle.speed,
      onToggleSpeed: () => {
        if (this.battle !== battle) return
        battle.speed = otherSpeed(battle.speed)
        this.speed = battle.speed
        battle.screen.setSpeed(battle.speed)
      },
      onChange: () => this.persistBattle(battle),
      onConfirm: () => this.confirmBattle(battle),
      title: t('tournament.relay', {
        round: run.round,
        rounds: tournamentRounds(),
        index: relay.duel,
        total: this.duelCount(run),
      }),
      subtitle: this.headerLine(run),
    })
    battle.screen = screen

    battle.swapButton = addOutlineButton(this, {
      x: SWAP_BUTTON_X,
      y: SWAP_BUTTON_Y,
      width: SWAP_BUTTON_W,
      height: SWAP_BUTTON_H,
      label: t('tournament.swapsButton', { left: left.random + left.faction }),
      parent: layer,
      pressSound: false,
      enabled: this.canSwapAny(run, battle),
      onClick: () => this.openSwapModal(battle),
    })

    this.battle = battle
    this.busy = false
    revealLayer(this, layer)

    // Restore a persisted resolved/finished state just in case the scene was
    // reloaded between the animation landing and the saved round advancing.
    if (state.winner !== null) {
      battle.locked = true
      screen.setBusy(true)
      this.scheduleBattle(battle, Math.max(200, Math.round(balance.dice.resolveStepMs / battle.speed)), () =>
        this.finishBattleDuel(battle),
      )
    } else if (state.phase !== 'planning') {
      battle.locked = true
      screen.setBusy(true)
      advanceDiceRound(state)
      battle.locked = false
      screen.clearSelection()
      screen.setBusy(false)
      this.persistBattle(battle)
    }
  }

  private canSwapAny(run: ActiveTournamentRun, battle: BattleView): boolean {
    if (battle.locked) return false
    const left = this.swapsLeft(run)
    const gold = this.store.state.gold
    return (
      (left.random > 0 && gold >= balance.economy.swapRandomCost) ||
      (left.faction > 0 && gold >= balance.economy.swapFactionCost)
    )
  }

  private persistBattle(battle: BattleView): void {
    const run = this.run
    if (!run || this.battle !== battle) return
    this.store.recordRound(run)
  }

  private scheduleBattle(battle: BattleView, delay: number, fn: () => void): void {
    const timer = this.time.delayedCall(delay, () => {
      const index = battle.timers.indexOf(timer)
      if (index >= 0) battle.timers.splice(index, 1)
      if (this.battle !== battle || !this.run) return
      fn()
    })
    battle.timers.push(timer)
  }

  private confirmBattle(battle: BattleView): void {
    if (this.battle !== battle || battle.locked || !this.run) return
    const state = battle.state
    if (state.phase !== 'planning' || !canConfirm(state)) return
    const before = { player: state.player.hp, enemy: state.enemy.hp }
    if (!resolveRound(state)) return
    battle.locked = true
    battle.screen.setBusy(true)
    battle.screen.refresh({ hp: before, active: state.initiative.first })
    this.updateBattleChrome(battle)
    const events = state.events.slice(state.resolveStart)
    animateDiceRound({
      state,
      screen: battle.screen,
      events,
      before,
      speed: () => battle.speed,
      isAlive: () => this.battle === battle && this.run !== null,
      schedule: (delay, fn) => this.scheduleBattle(battle, delay, fn),
      onDone: () => {
        battle.screen.refresh({
          hp: { player: state.player.hp, enemy: state.enemy.hp },
          active: null,
        })
        if (state.winner !== null) {
          const delay = Math.max(200, Math.round(balance.dice.resultDelayMs / battle.speed))
          this.scheduleBattle(battle, delay, () => this.finishBattleDuel(battle))
          return
        }
        advanceDiceRound(state)
        battle.locked = false
        battle.screen.clearSelection()
        battle.screen.setBusy(false)
        this.updateBattleChrome(battle)
        this.persistBattle(battle)
      },
    })
  }

  private updateBattleChrome(battle: BattleView): void {
    const run = this.run
    if (!run || !isTournamentRun(run)) return
    const left = this.swapsLeft(run)
    battle.screen.setSubtitle(this.headerLine(run))
    battle.swapButton.setLabel(
      t('tournament.swapsButton', { left: left.random + left.faction }),
    )
    battle.swapButton.setEnabled(this.canSwapAny(run, battle))
  }

  private finishBattleDuel(battle: BattleView): void {
    const run = this.run
    if (this.battle !== battle || !run || !isTournamentRun(run)) return

    const relay = battle.relay
    finishRelayDuel(relay, run.dungeon.cards, run.tournament.enemyLine, {
      seed: run.seed,
    })
    this.destroyBattle()

    if (relay.winner !== null) {
      this.store.recordRound(run)
      this.resolveRound(run, relay)
      return
    }

    this.store.recordRound(run)
    if (relay.current) {
      this.showBattle(run, relay)
    }
  }

  private resolveRound(run: ActiveTournamentRun, relay: MetaTournamentRelayState): void {
    const resolution = commitTournamentRound(this.store, run, relay)
    this.destroyBattle()
    this.busy = false

    if (resolution.finished) {
      restartScene(this)
      return
    }
    this.showRoundResult(resolution)
  }

  private openSwapModal(battle: BattleView): void {
    if (this.battle !== battle || battle.locked) return
    if (battle.swapModal) {
      this.closeSwapModal(battle)
      return
    }
    const run = this.run
    if (!run || !isTournamentRun(run)) return

    const modal = this.add.container(0, 0)
    modal.setDepth(1000)
    battle.layer.add(modal)
    battle.layer.bringToTop(modal)
    battle.swapModal = modal

    const panelW = 820
    const panelH = 560
    const panelX = VIEW.W / 2
    const panelY = VIEW.H / 2
    const panelLeft = panelX - panelW / 2
    const panelTop = panelY - panelH / 2

    const scrim = this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x05030a, 0.78)
      .setInteractive()
    scrim.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const inside =
        pointer.x >= panelLeft &&
        pointer.x <= panelLeft + panelW &&
        pointer.y >= panelTop &&
        pointer.y <= panelTop + panelH
      if (!inside) this.closeSwapModal(battle)
    })
    modal.add(scrim)

    const g = this.add.graphics()
    g.fillStyle(L.color.surface, 0.98)
    g.fillRoundedRect(panelLeft, panelTop, panelW, panelH, L.panel.radius + 4)
    g.lineStyle(L.panel.strongStrokeWidth, L.color.gold, 1)
    g.strokeRoundedRect(panelLeft, panelTop, panelW, panelH, L.panel.radius + 4)
    g.lineStyle(1, L.color.line, 1)
    g.lineBetween(panelLeft + 32, panelTop + 84, panelLeft + panelW - 32, panelTop + 84)
    modal.add(g)

    const blocker = this.add
      .rectangle(panelX, panelY, panelW, panelH, 0xffffff, 0.001)
      .setInteractive()
    blocker.on('pointerdown', () => {
      // Keep clicks inside the modal from bubbling to the scrim.
    })
    modal.add(blocker)

    modal.add(
      this.add
        .text(panelLeft + 36, panelTop + 44, t('tournament.swaps'), {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.gold),
        })
        .setOrigin(0, 0.5),
    )

    addOutlineButton(this, {
      x: panelLeft + panelW - 56,
      y: panelTop + 44,
      width: 48,
      height: 42,
      label: '✕',
      fontSize: '22px',
      pressSound: false,
      parent: modal,
      onClick: () => this.closeSwapModal(battle),
    })

    modal.add(
      this.add
        .text(
          panelLeft + 36,
          panelTop + 108,
          t('tournament.swapActive', {
            name: this.cardName(battle.state.player.cardId),
          }),
          {
            fontFamily: L.family.serif,
            fontSize: L.font.body,
            color: colorToCss(L.color.ink),
          },
        )
        .setOrigin(0, 0.5),
    )

    modal.add(
      this.add
        .text(
          panelX,
          panelTop + 146,
          t('tournament.swapsHint', {
            random: balance.economy.swapRandomCost,
            faction: balance.economy.swapFactionCost,
          }),
          {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.dim),
            align: 'center',
            wordWrap: { width: panelW - 72, useAdvancedWrap: true },
          },
        )
        .setOrigin(0.5, 0),
    )

    const left = this.swapsLeft(run)
    const gold = this.store.state.gold
    const randomAvailable =
      left.random > 0 && gold >= balance.economy.swapRandomCost && !battle.locked
    const factionAvailable =
      left.faction > 0 && gold >= balance.economy.swapFactionCost && !battle.locked

    const randomNote =
      left.random <= 0
        ? t('tournament.limitReached')
        : gold < balance.economy.swapRandomCost
          ? t('tournament.notEnoughGold', { cost: balance.economy.swapRandomCost })
          : t('tournament.left', { left: left.random })
    const factionNote =
      left.faction <= 0
        ? t('tournament.limitReached')
        : gold < balance.economy.swapFactionCost
          ? t('tournament.notEnoughGold', { cost: balance.economy.swapFactionCost })
          : t('tournament.left', { left: left.faction })

    addOutlineButton(this, {
      x: panelX - 200,
      y: panelTop + 276,
      width: 320,
      height: 60,
      label: t('tournament.swapRandom', { cost: balance.economy.swapRandomCost }),
      parent: modal,
      enabled: randomAvailable,
      fontSize: L.font.body,
      onClick: () => this.tryBattleSwap(battle, 'random'),
    })
    modal.add(
      this.add
        .text(panelX - 200, panelTop + 318, randomNote, {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(randomAvailable ? L.color.success : L.color.mute),
        })
        .setOrigin(0.5),
    )

    addOutlineButton(this, {
      x: panelX + 200,
      y: panelTop + 276,
      width: 320,
      height: 60,
      label: t('tournament.swapFaction', { cost: balance.economy.swapFactionCost }),
      parent: modal,
      enabled: factionAvailable,
      fontSize: L.font.body,
      onClick: () => this.tryBattleSwap(battle, 'faction'),
    })
    modal.add(
      this.add
        .text(panelX + 200, panelTop + 318, factionNote, {
          fontFamily: L.family.sans,
          fontSize: L.font.tiny,
          color: colorToCss(factionAvailable ? L.color.success : L.color.mute),
        })
        .setOrigin(0.5),
    )

    const footer = this.add
      .text(panelX, panelTop + 390, '', {
        fontFamily: L.family.sans,
        fontSize: L.font.small,
        color: colorToCss(FACTION_COLORS[this.factionChoice]),
      })
      .setOrigin(0.5)
    modal.add(footer)

    const chips: Array<{
      faction: Faction
      rect: Phaser.GameObjects.Rectangle
      label: Phaser.GameObjects.Text
    }> = []

    const paint = (): void => {
      for (const chip of chips) {
        const selected = chip.faction === this.factionChoice
        chip.rect.setFillStyle(selected ? L.color.overlay : L.color.surface2)
        chip.rect.setStrokeStyle(
          2,
          selected ? FACTION_COLORS[chip.faction] : L.color.line,
        )
        chip.label.setColor(colorToCss(selected ? L.color.ink : L.color.dim))
      }
      footer
        .setText(t('tournament.factionChoice', { faction: factionName(this.factionChoice) }))
        .setColor(colorToCss(FACTION_COLORS[this.factionChoice]))
    }

    FACTIONS.forEach((faction, index) => {
      const x = panelX - 270 + index * 180
      const rect = this.add
        .rectangle(
          x,
          panelTop + 448,
          160,
          44,
          faction === this.factionChoice ? L.color.overlay : L.color.surface2,
        )
        .setStrokeStyle(2, L.color.line)
        .setInteractive({ useHandCursor: true })
      rect.on('pointerdown', () => {
        this.factionChoice = faction
        paint()
      })
      modal.add(rect)

      const label = this.add
        .text(x, panelTop + 448, factionName(faction), {
          fontFamily: L.family.sans,
          fontSize: L.font.small,
          color: colorToCss(L.color.dim),
        })
        .setOrigin(0.5)
      modal.add(label)
      chips.push({ faction, rect, label })
    })
    paint()

    const keyboard = this.input.keyboard
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      this.closeSwapModal(battle)
    }
    keyboard?.on('keydown', onKeyDown)
    battle.swapModalCleanup = () => {
      keyboard?.off('keydown', onKeyDown)
      battle.swapModal = null
      if (modal.active) modal.destroy(true)
    }
  }

  private closeSwapModal(battle: BattleView): void {
    const cleanup = battle.swapModalCleanup
    battle.swapModalCleanup = null
    battle.swapModal = null
    cleanup?.()
  }

  private tryBattleSwap(battle: BattleView, kind: TournamentSwapKind): void {
    const run = this.run
    if (this.battle !== battle || battle.locked || !run || !isTournamentRun(run)) return

    const result = swapTournamentCard(this.store, run, kind, this.factionChoice)
    if (!result.ok) return
    audio.play('press')
    this.closeSwapModal(battle)
    battle.names.player = this.cardName(battle.state.player.cardId)
    battle.screen.refresh()
    this.updateBattleChrome(battle)
    this.persistBattle(battle)
  }

  private destroyBattle(): void {
    const battle = this.battle
    if (!battle) return
    for (const timer of battle.timers) timer.remove(false)
    battle.timers.length = 0
    const cleanup = battle.swapModalCleanup
    battle.swapModalCleanup = null
    battle.swapModal = null
    cleanup?.()
    battle.screen.destroy()
    this.tweens.killTweensOf(battle.layer)
    battle.layer.destroy(true)
    this.battle = null
  }

  private showRoundResult(resolution: TournamentResolution): void {
    const win = resolution.winner === 'player'
    audio.play(win ? 'victory' : 'defeat')
    const mark = markOverlay(this)
    const title = resolution.wonAll
      ? t('tournament.won')
      : resolution.finished
        ? win
          ? t('tournament.stopped')
          : t('tournament.lost')
        : t('tournament.roundWon')

    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.82)
      .setInteractive()
    this.add
      .rectangle(VIEW.W / 2, VIEW.H / 2, 900, 560, L.color.surface2)
      .setStrokeStyle(L.panel.strongStrokeWidth, win ? L.color.success : L.color.danger)

    this.add
      .text(VIEW.W / 2, VIEW.H / 2 - 190, title, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(win ? L.color.success : L.color.danger),
      })
      .setOrigin(0.5)

    const details = [
      t('tournament.roundResult', { round: resolution.round, total: tournamentRounds(), pot: resolution.pot }),
      resolution.wonAll
        ? t('tournament.payout', { payout: resolution.payout })
        : resolution.stopped === 'not-enough-gold'
          ? t('tournament.nextBetLost')
          : resolution.finished
            ? t('tournament.potLost', { pot: resolution.pot })
            : t('tournament.nextBetInBank'),
      t('tournament.gold', { gold: this.store.state.gold }),
    ]

    details.forEach((line, index) => {
      this.add
        .text(VIEW.W / 2, VIEW.H / 2 - 116 + index * 44, line, {
          fontFamily: L.family.sans,
          fontSize: L.font.body,
          color: colorToCss(index === 0 ? L.color.dim : L.color.ink),
        })
        .setOrigin(0.5)
    })

    this.button(VIEW.W / 2, VIEW.H / 2 + 170, 300, 64, t('tournament.next'), () => {
      this.busy = false
      restartScene(this)
    }, true)

    revealNewChildren(this, mark)
  }

  private buildResults(run: ActiveTournamentRun): void {
    const tournament = run.tournament
    const wins = tournament.results.filter((result) => result.winner === 'player').length
    const total = tournamentRounds()
    const title = tournament.wonAll
      ? t('tournament.won')
      : tournament.stopped === 'not-enough-gold'
        ? t('tournament.stopped')
        : t('tournament.lost')

    audio.play(tournament.wonAll ? 'victory' : 'defeat')
    this.buildHeader(
      t('tournament.summaryTitle'),
      t('tournament.summaryLine', { wins, total }),
    )

    this.add
      .text(VIEW.W / 2, 220, title, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(tournament.wonAll ? L.color.gold : L.color.danger),
      })
      .setOrigin(0.5)

    const subtitle = tournament.wonAll
      ? t('tournament.allWon')
      : tournament.stopped === 'not-enough-gold'
        ? t('tournament.betUnpaid')
        : t('tournament.roundLost')

    this.add
      .text(VIEW.W / 2, 280, subtitle, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)

    const lines = [
      t('tournament.bank', { pot: tournament.pot }),
      tournament.wonAll
        ? t('tournament.payoutLine', { payout: tournament.payout ?? 0 })
        : t('tournament.lostLine', { pot: tournament.pot }),
      t('tournament.gold', { gold: this.store.state.gold }),
      t('tournament.betsInBank', { count: tournament.results.length }),
    ]

    lines.forEach((line, index) => {
      this.add
        .text(VIEW.W / 2, 380 + index * 52, line, {
          fontFamily: L.family.sans,
          fontSize: L.font.h2,
          color: colorToCss(index === 0 ? L.color.gold : L.color.ink),
        })
        .setOrigin(0.5)
    })

    const message = this.add
      .text(VIEW.W / 2, 700, '', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.warning),
      })
      .setOrigin(0.5)

    this.button(VIEW.W / 2 - 190, 820, 300, 66, t('tournament.menu'), () => {
      this.store.decide((state) => {
        if (state.run?.kind === 'tournament' && state.run.tournament?.finished) {
          state.run = null
        }
      })
      startScene(this, SCENES.menu)
    }, false)

    this.button(VIEW.W / 2 + 190, 820, 300, 66, t('tournament.newTournament'), () => {
      const result = startTournament(this.store)
      if (!result.ok) {
        message.setText(
          t('tournament.needBet', { bet: tournamentBet(), gold: this.store.state.gold }),
        )
        return
      }
      restartScene(this)
    }, true, canStartTournament(this.store.state))

    if (!canStartTournament(this.store.state)) {
      message.setText(
        t('tournament.needBet', { bet: tournamentBet(), gold: this.store.state.gold }),
      )
    }
  }

  private button(
    x: number,
    y: number,
    width: number,
    height: number,
    label: string,
    action: () => void,
    primary: boolean,
    enabled = true,
  ): void {
    addOutlineButton(this, {
      x,
      y,
      width,
      height,
      label,
      primary,
      enabled,
      fontSize: L.font.h2,
      onClick: action,
    })
  }

  private rentedVm(card: ActiveTournamentRun['dungeon']['cards'][number]): CardVM {
    return {
      id: card.cardId,
      name: this.cardName(card.cardId),
      faction: card.faction,
      cls: card.cls,
      level: card.level ?? 1,
      atk: card.atk,
      hp: card.hp,
      maxHp: card.maxHp,
      dmg: card.dmg,
      speed: card.speed,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive: false,
    }
  }

  private duelVm(combatant: Combatant, name: string, hpOverride?: number): CardVM {
    return {
      id: combatant.cardId,
      name,
      faction: combatant.faction,
      cls: combatant.cls,
      level: combatant.level ?? 1,
      atk: combatant.atk,
      hp: hpOverride ?? combatant.hp,
      maxHp: combatant.maxHp,
      dmg: combatant.dmg,
      speed: combatant.speed,
      xp: 0,
      xpMax: 1,
      artifact: null,
      traitActive: false,
    }
  }

  private cardName(instanceId: string): string {
    const base = baseCardId(instanceId)
    const fallback = this.cards.find((card) => card.id === base)?.name ?? base
    return localizedCardName(base, fallback)
  }
}
