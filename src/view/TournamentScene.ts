import Phaser from 'phaser'
import { balance } from '../engine/balance.ts'
import { loadCards } from '../engine/cards.ts'
import type { Combatant, CombatState, Side } from '../engine/combat.ts'
import { MetaStore, type MetaRun } from '../engine/meta.ts'
import {
  canStartTournament,
  commitTournamentRound,
  isTournamentRun,
  prepareTournamentRound,
  startTournament,
  swapTournamentCard,
  tournamentBet,
  tournamentRounds,
  type ActiveTournamentRun,
  type PreparedTournamentRound,
  type TournamentResolution,
  type TournamentSwapKind,
} from '../engine/tournamentMeta.ts'
import { baseCardId } from '../engine/squad.ts'
import type { Card, Faction } from '../engine/types.ts'
import { CardView, type CardVM } from './CardView.ts'
import { attachAutosaveIndicator } from './autosave.ts'
import { CombatRunner } from './combatRunner.ts'
import { EventFeed } from './eventFeed.ts'
import { L, TEXT_SHADOW, VIEW } from './layout.ts'
import { addSceneNav } from './navBar.ts'
import {
  FACTION_COLORS,
  FACTION_LABELS,
  colorToCss,
  defaultSpeed,
  formatEvent,
  otherSpeed,
  type SideNames,
} from './presentation.ts'
import { SCENES } from './routing.ts'
import { addSceneBackground, preloadSceneBackground } from './sceneBackground.ts'
import { preloadCardArt } from './cardArt.ts'
import { audio, playCombatEventSound } from './audio.ts'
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
const DUEL_SCALE = 0.86
const DUEL_RESULT_DELAY_MS = 520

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

interface DuelView {
  layer: Phaser.GameObjects.Container
  state: CombatState
  names: SideNames
  feed: EventFeed
  cards: Record<Side, CardView>
  log: Phaser.GameObjects.Text
  runner: CombatRunner
  highlights: Record<Side, Phaser.GameObjects.Rectangle>
  soundCursor: number
}

/**
 * Tournament meta view. Rentals, pot, swaps and round resolution live in
 * `tournamentMeta.ts`; this scene only renders the saved run and forwards
 * decisions through `MetaStore`, which autosaves after every step.
 */
export class TournamentScene extends Phaser.Scene {
  private store!: MetaStore
  private cards: Card[] = []
  private run: MetaRun | null = null
  private factionChoice: Faction = 'light'
  private speed = defaultSpeed()
  private busy = false
  private relay: PreparedTournamentRound | null = null
  private relayIndex = 0
  private duel: DuelView | null = null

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
    this.relay = null
    this.relayIndex = 0
    this.duel = null
    this.run = isTournamentRun(this.store.state.run) ? this.store.state.run : null

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.duel?.runner.stop()
      this.duel = null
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
      .text(VIEW.W - L.margin - 70, 28, `Золото: ${this.store.state.gold}`, {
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

    this.buildHeader('Турнир', `${rounds} раунда · арендные бойцы · ставка ${bet} за раунд`)

    this.add.text(CONTENT_LEFT, 150, 'Правила банка', {
      fontFamily: L.family.serif,
      fontSize: L.font.h2,
      color: colorToCss(L.color.gold),
    })

    const rules = [
      'Бойцы арендные, коллекция и отряд не используются.',
      `Раунды: ${balance.tournament.roundSizes.join(' / ')} бойцов, уровень аренды ${balance.tournament.borrowedLevelsByRound.join(' / ')}.`,
      `В начале каждого раунда ${bet} золота уходит в банк.`,
      'Победа во всех трёх раундах выплачивает банк вам; поражение в любом раунде забирает внесённое.',
      `Замены арендной линии: случайная ${balance.economy.swapRandomCost}, по фракции ${balance.economy.swapFactionCost} — по одному разу за раунд.`,
    ]

    rules.forEach((line, index) => {
      this.add.text(CONTENT_LEFT, 200 + index * 44, `· ${line}`, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.ink),
        wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
      })
    })

    this.add.text(CONTENT_LEFT, 500, `В банке сейчас: 0`, {
      fontFamily: L.family.sans,
      fontSize: L.font.body,
      color: colorToCss(L.color.dim),
      wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
    })
    this.add.text(CONTENT_LEFT, 536, `Ставка: ${bet} · на счету: ${this.store.state.gold}`, {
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

    this.button(PANEL_CENTER_X, 790, 460, 70, 'Начать турнир', () => {
      const result = startTournament(this.store)
      if (!result.ok) {
        message.setText(`Нужно ${bet} золота на ставку — сейчас ${this.store.state.gold}`)
        return
      }
      audio.play('deploy')
      restartScene(this)
    }, true, canStartTournament(this.store.state))

    if (!canStartTournament(this.store.state)) {
      message.setText(`Нужно ${bet} золота на ставку — сейчас ${this.store.state.gold}`)
    }
  }

  private buildRound(run: ActiveTournamentRun): void {
    const tournament = run.tournament
    const total = tournamentRounds()
    const bet = tournamentBet()

    this.buildHeader(
      `Турнир · раунд ${run.round}/${total}`,
      `Банк: ${tournament.pot} · ставка ${bet} за раунд · арендные бойцы`,
    )

    this.add
      .text(CONTENT_LEFT, PANEL_TOP + 18, 'Бойцы арендные, коллекция не используется.', {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.xp),
        wordWrap: { width: CONTENT_WIDTH, useAdvancedWrap: true },
      })

    this.add
      .text(
        LEFT_HALF_CENTER,
        170,
        `Ваша арендная линия · уровень ${balance.tournament.borrowedLevelsByRound[run.round - 1] ?? 1}`,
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
      .text(RIGHT_HALF_CENTER, 170, 'Арендные враги раунда', {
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
      .text(PANEL_CENTER_X, 864, `Банк турнира: ${tournament.pot}`, {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.gold),
      })
      .setOrigin(0.5)

    this.button(PANEL_CENTER_X, 930, 460, 72, 'В бой', () => this.beginBattle(), true)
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
      .text(PANEL_CENTER_X, 556, 'Замены арендной линии', {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      })
      .setOrigin(0.5)

    this.add
      .text(
        PANEL_CENTER_X,
        588,
        `Замены тратят ваше золото (${balance.economy.swapRandomCost} / ${balance.economy.swapFactionCost}), но не трогают коллекцию и отряд.`,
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
      `Случайная · ${balance.economy.swapRandomCost}`,
      randomLimit - tournament.swaps.random,
      balance.economy.swapRandomCost,
    )
    this.swapButton(
      'faction',
      PANEL_CENTER_X + 180,
      660,
      `Фракция · ${balance.economy.swapFactionCost}`,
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
        .setText(`Фракция для замены: ${FACTION_LABELS[this.factionChoice]}`)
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
        .text(x, 748, FACTION_LABELS[faction], {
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
        ? 'Лимит за раунд исчерпан'
        : !affordable
          ? `Не хватает золота (${cost})`
          : `Осталось: ${left}`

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
    if (!this.run || !isTournamentRun(this.run) || this.busy) return

    this.busy = true
    audio.play('deploy')
    this.relay = prepareTournamentRound(this.run)
    this.relayIndex = 0
    this.showNextDuel()
  }

  private showNextDuel(): void {
    const prepared = this.relay
    const run = this.run
    if (!prepared || !run || !isTournamentRun(run)) return

    const state = prepared.replays[this.relayIndex]
    if (!state) {
      this.finishRelay()
      return
    }

    const names: SideNames = {
      player: this.cardName(state.player.cardId),
      enemy: this.cardName(state.enemy.cardId),
    }
    const layer = this.add.container(0, 0)

    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, VIEW.W, VIEW.H, 0x000000, 0.84)
        .setInteractive(),
    )
    layer.add(
      this.add
        .rectangle(VIEW.W / 2, VIEW.H / 2, 1500, 860, L.color.surface)
        .setStrokeStyle(L.panel.strongStrokeWidth, L.color.line),
    )
    layer.add(
      this.add
        .text(
          VIEW.W / 2,
          158,
          `Эстафета · раунд ${run.round} · дуэль ${this.relayIndex + 1}/${prepared.replays.length}`,
          {
            fontFamily: L.family.serif,
            fontSize: L.font.title,
            color: colorToCss(L.color.gold),
          },
        )
        .setOrigin(0.5),
    )

    const initiative = state.events.find((event) => event.type === 'initiative')
    if (initiative) {
      layer.add(
        this.add
          .text(VIEW.W / 2, 198, formatEvent(initiative, names), {
            fontFamily: L.family.sans,
            fontSize: L.font.small,
            color: colorToCss(L.color.gold),
          })
          .setOrigin(0.5),
      )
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
    layer.add(highlights.player)
    layer.add(highlights.enemy)

    const playerCard = new CardView(
      this,
      playerX,
      cardY,
      this.duelVm(state.player, names.player),
      DUEL_SCALE,
    )
    const enemyCard = new CardView(
      this,
      enemyX,
      cardY,
      this.duelVm(state.enemy, names.enemy),
      DUEL_SCALE,
    )
    layer.add(playerCard)
    layer.add(enemyCard)

    layer.add(
      this.add
        .text(VIEW.W / 2, centerY, 'VS', {
          fontFamily: L.family.serif,
          fontSize: L.font.h2,
          color: colorToCss(L.color.mute),
        })
        .setOrigin(0.5),
    )

    layer.add(
      this.add
        .rectangle(VIEW.W / 2, 820, 1200, 190, L.color.surface2)
        .setStrokeStyle(2, L.color.line),
    )
    layer.add(
      this.add.text(VIEW.W / 2 - 580, 742, 'Журнал боя', {
        fontFamily: L.family.serif,
        fontSize: L.font.h2,
        color: colorToCss(L.color.ink),
      }),
    )
    const log = this.add.text(VIEW.W / 2 - 580, 775, '', {
      fontFamily: L.family.mono,
      fontSize: L.font.small,
      color: colorToCss(L.color.dim),
      lineSpacing: 3,
      wordWrap: { width: 1160, useAdvancedWrap: true },
    })
    layer.add(log)

    const speedButton = addOutlineButton(this, {
      x: VIEW.W / 2 + 560,
      y: 158,
      width: 220,
      height: 48,
      label: `Скорость: ${this.speed}x`,
      onClick: () => {
        const duel = this.duel
        if (!duel) return
        duel.runner.setSpeed(otherSpeed(duel.runner.currentSpeed))
        this.speed = duel.runner.currentSpeed
        speedButton.setLabel(`Скорость: ${this.speed}x`)
      },
    })
    layer.add(speedButton.container)

    const feed = new EventFeed(names, 8)
    const runner = new CombatRunner(state, {
      tickMs: balance.combat.tickMs,
      speed: this.speed,
      onTick: () => this.refreshDuel(),
      onFinish: () => this.finishDuel(),
    })

    this.duel = {
      layer,
      state,
      names,
      feed,
      cards: { player: playerCard, enemy: enemyCard },
      log,
      runner,
      highlights,
      soundCursor: 0,
    }

    revealLayer(this, layer)
    this.refreshDuel()
    runner.start()
  }

  private refreshDuel(): void {
    const duel = this.duel
    if (!duel) return

    const update = duel.feed.drain(duel.state.events)
    if (update.added.length > 0) duel.log.setText(update.lines.join('\n'))

    for (; duel.soundCursor < duel.state.events.length; duel.soundCursor += 1) {
      const event = duel.state.events[duel.soundCursor]
      if (event) playCombatEventSound(event)
    }

    duel.cards.player.refresh(this.duelVm(duel.state.player, duel.names.player))
    duel.cards.enemy.refresh(this.duelVm(duel.state.enemy, duel.names.enemy))

    for (const side of ['player', 'enemy'] as const) {
      const active = !duel.state.winner && duel.state.turn === side
      duel.highlights[side].setFillStyle(L.color.gold, active ? 0.1 : 0)
      duel.highlights[side].setStrokeStyle(4, L.color.gold, active ? 1 : 0)
    }
  }

  private finishDuel(): void {
    const duel = this.duel
    if (!duel) return

    duel.runner.stop()
    this.time.delayedCall(DUEL_RESULT_DELAY_MS, () => {
      if (this.duel !== duel) return
      this.tweens.killTweensOf(duel.layer)
      duel.layer.destroy(true)
      this.duel = null
      this.relayIndex += 1
      this.showNextDuel()
    })
  }

  private finishRelay(): void {
    const run = this.run
    const prepared = this.relay
    if (!run || !prepared || !isTournamentRun(run)) return

    const resolution = commitTournamentRound(this.store, run, prepared.relay)
    this.relay = null

    // A finished tournament has its own screen with the pot result and the
    // «В меню» / «Новый турнир» actions, so reload straight into it.
    if (resolution.finished) {
      restartScene(this)
      return
    }

    this.showRoundResult(resolution)
  }

  private showRoundResult(resolution: TournamentResolution): void {
    const win = resolution.winner === 'player'
    audio.play(win ? 'victory' : 'defeat')
    const mark = markOverlay(this)
    const title = resolution.wonAll
      ? 'Турнир выигран'
      : resolution.finished
        ? win
          ? 'Турнир остановлен'
          : 'Турнир проигран'
        : 'Раунд выигран'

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
      `Раунд ${resolution.round}/${tournamentRounds()} · банк: ${resolution.pot}`,
      resolution.wonAll
        ? `Выплата банка: +${resolution.payout}`
        : resolution.stopped === 'not-enough-gold'
          ? 'Не хватило золота на следующую ставку — банк потерян'
          : resolution.finished
            ? `Банк потерян: ${resolution.pot}`
            : 'Ставка следующего раунда ушла в банк',
      `Золото: ${this.store.state.gold}`,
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

    this.button(VIEW.W / 2, VIEW.H / 2 + 170, 300, 64, 'Дальше', () => {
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
      ? 'Турнир выигран'
      : tournament.stopped === 'not-enough-gold'
        ? 'Турнир остановлен'
        : 'Турнир проигран'

    audio.play(tournament.wonAll ? 'victory' : 'defeat')
    this.buildHeader('Турнир · итоги', `Пройдено раундов: ${wins}/${total}`)

    this.add
      .text(VIEW.W / 2, 220, title, {
        fontFamily: L.family.serif,
        fontSize: L.font.title,
        color: colorToCss(tournament.wonAll ? L.color.gold : L.color.danger),
      })
      .setOrigin(0.5)

    const subtitle = tournament.wonAll
      ? 'Все три раунда пройдены — банк возвращён.'
      : tournament.stopped === 'not-enough-gold'
        ? 'Ставка следующего раунда не оплачена, банк потерян.'
        : 'Поражение в раунде — внесённое в банк потеряно.'

    this.add
      .text(VIEW.W / 2, 280, subtitle, {
        fontFamily: L.family.sans,
        fontSize: L.font.body,
        color: colorToCss(L.color.dim),
      })
      .setOrigin(0.5)

    const lines = [
      `Банк: ${tournament.pot}`,
      tournament.wonAll ? `Выплата: +${tournament.payout ?? 0}` : `Потеряно: ${tournament.pot}`,
      `Золото: ${this.store.state.gold}`,
      `Вошедших в банк ставок: ${tournament.results.length}`,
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

    this.button(VIEW.W / 2 - 190, 820, 300, 66, 'В меню', () => {
      this.store.decide((state) => {
        if (state.run?.kind === 'tournament' && state.run.tournament?.finished) {
          state.run = null
        }
      })
      startScene(this, SCENES.menu)
    }, false)

    this.button(VIEW.W / 2 + 190, 820, 300, 66, 'Новый турнир', () => {
      const result = startTournament(this.store)
      if (!result.ok) {
        message.setText(
          `Нужно ${tournamentBet()} золота на ставку — сейчас ${this.store.state.gold}`,
        )
        return
      }
      restartScene(this)
    }, true, canStartTournament(this.store.state))

    if (!canStartTournament(this.store.state)) {
      message.setText(
        `Нужно ${tournamentBet()} золота на ставку — сейчас ${this.store.state.gold}`,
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

  private duelVm(combatant: Combatant, name: string): CardVM {
    return {
      id: combatant.cardId,
      name,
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
      artifact: null,
      traitActive: false,
    }
  }

  private cardName(instanceId: string): string {
    const base = baseCardId(instanceId)
    return this.cards.find((card) => card.id === base)?.name ?? base
  }
}
