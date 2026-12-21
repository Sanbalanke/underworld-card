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
    }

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
      subtitle: t('tournament.bankLine', {
        pot: run.tournament.pot,
        bet: tournamentBet(),
      }),
    })
    battle.screen = screen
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
        this.persistBattle(battle)
      },
    })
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

  private destroyBattle(): void {
    const battle = this.battle
    if (!battle) return
    for (const timer of battle.timers) timer.remove(false)
    battle.timers.length = 0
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
