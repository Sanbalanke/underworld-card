import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import { createCombat, type CombatState, type Side } from './combat.ts'
import type { DungeonState } from './dungeon.ts'
import { percentOf } from './percent.ts'
import {
  MetaStore,
  type MetaRun,
  type MetaState,
  type MetaTournamentState,
  type TournamentStopReason,
} from './meta.ts'
import { runRelay, type RelayResult } from './relay.ts'
import { mulberry32 } from './rng.ts'
import type { RunCard } from './runStats.ts'
import type { Card, Faction } from './types.ts'

export type TournamentSwapKind = 'random' | 'faction'

export type TournamentBlockReason =
  | 'not-enough-gold'
  | 'limit'
  | 'finished'
  | 'no-active-run'
  | 'no-candidate'

export interface StartTournamentResult {
  ok: boolean
  reason: TournamentBlockReason | null
  required: number
  gold: number
  run: MetaRun | null
}

export interface TournamentSwapResult {
  ok: boolean
  reason: TournamentBlockReason | null
  cost: number
  gold: number
}

export interface PreparedTournamentRound {
  /** Engine result of the whole relay; committed after the view plays it. */
  relay: RelayResult
  /** Fresh combats with the same entry HP/seed, one per relay duel. */
  replays: CombatState[]
}

export interface TournamentResolution {
  round: number
  winner: Side
  pot: number
  payout: number
  finished: boolean
  wonAll: boolean
  roundAdvanced: boolean
  stopped: TournamentStopReason | null
}

export type ActiveTournamentRun = MetaRun & { tournament: MetaTournamentState }

export function isTournamentRun(run: MetaRun | null): run is ActiveTournamentRun {
  return run?.kind === 'tournament' && run.tournament !== undefined
}

export function tournamentRounds(): number {
  return balance.tournament.roundSizes.length
}

export function tournamentBet(): number {
  return balance.economy.tournamentBetPerRound
}

export function canStartTournament(state: MetaState): boolean {
  return state.gold >= tournamentBet()
}

function tournamentOf(run: MetaRun): MetaTournamentState {
  if (!run.tournament) throw new Error('tournament state is missing from the run')
  return run.tournament
}

function lineSize(round: number): number {
  return balance.tournament.roundSizes[round - 1] ?? 0
}

function borrowedLevel(round: number): number {
  return balance.tournament.borrowedLevelsByRound[round - 1] ?? 1
}

function regularPool(): Card[] {
  return loadCards().filter((card) => !card.isBoss)
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1))
    const current = items[index]
    items[index] = items[swap]
    items[swap] = current
  }
  return items
}

function rented(card: Card, level: number, slot: number, tag: string): RunCard {
  const capped = Math.min(level, card.levels.length)
  const stats = card.levels[capped - 1] ?? card.levels[0]
  return {
    cardId: `${card.id}#${tag}-${slot}`,
    faction: card.faction,
    cls: card.cls,
    atk: stats.atk,
    maxHp: stats.hp,
    hp: stats.hp,
    dmg: stats.dmg,
    speed: stats.speed,
    level: capped,
    isBoss: false,
  }
}

/**
 * Builds one rented line. The pool is seeded-shuffled first, so the entry order
 * is random, and only regular classes (no bosses) are ever picked.
 */
function generateLine(seed: number, tag: string, round: number): RunCard[] {
  const rng = mulberry32(seed)
  const level = borrowedLevel(round)
  const size = lineSize(round)
  const pool = shuffle(regularPool(), rng)
  const line: RunCard[] = []

  for (let slot = 0; slot < size; slot += 1) {
    const card = pool[slot]
    if (!card) break
    line.push(rented(card, level, slot, tag))
  }

  return line
}

function rosterState(cards: readonly RunCard[], seed: number, round: number): DungeonState {
  return {
    seed,
    round,
    artifacts: [],
    playerTraits: [],
    cards: cards.map((card) => ({ ...card, hp: card.maxHp })),
    activeCardId: null,
    eliminated: [],
    rotation: {},
    stats: {},
    results: [],
    finished: false,
  }
}

function beginRound(run: MetaRun, round: number): void {
  const tournament = tournamentOf(run)
  const playerLine = generateLine(run.seed + round, `t${round}p`, round)
  const enemyLine = generateLine(run.seed + round + 1, `t${round}e`, round)

  run.round = round
  run.dungeon = rosterState(playerLine, run.seed, round)
  tournament.enemyLine = enemyLine
  tournament.swaps = { random: 0, faction: 0 }
}

/**
 * Starts a new tournament. Cards are irrelevant: both lines are rented regular
 * fighters. The only gate is the first round's bet.
 */
export function startTournament(
  store: MetaStore,
  seed: number = Date.now(),
): StartTournamentResult {
  const required = tournamentBet()
  const gold = store.state.gold

  if (gold < required) {
    return { ok: false, reason: 'not-enough-gold', required, gold, run: null }
  }

  const round = 1
  const playerLine = generateLine(seed + round, `t${round}p`, round)
  const enemyLine = generateLine(seed + round + 1, `t${round}e`, round)
  const tournament: MetaTournamentState = {
    pot: required,
    swaps: { random: 0, faction: 0 },
    swapSpent: 0,
    roll: 0,
    enemyLine,
    results: [],
    finished: false,
    wonAll: false,
    payout: 0,
  }
  const run: MetaRun = {
    kind: 'tournament',
    seed,
    round,
    dungeon: rosterState(playerLine, seed, round),
    tournament,
  }

  store.state.gold = gold - required
  store.state.run = run
  store.save()

  return { ok: true, reason: null, required, gold: store.state.gold, run }
}

/**
 * Runs the relay engine for the current round and exposes replayable versions
 * of every duel. The relay is deterministic, so replaying each duel from its
 * stored entry HP and the same seed shows exactly the committed result.
 */
export function prepareTournamentRound(run: MetaRun): PreparedTournamentRound {
  const tournament = tournamentOf(run)
  if (tournament.finished) throw new Error('tournament is already finished')

  const relay = runRelay(run.dungeon.cards, tournament.enemyLine, { seed: run.seed })
  const replays = relay.duels.map((duel) =>
    createCombat(
      { ...duel.combat.player, hp: duel.playerEntryHp },
      { ...duel.combat.enemy, hp: duel.enemyEntryHp },
      { seed: run.seed },
    ),
  )

  return { relay, replays }
}

/**
 * Commits a prepared relay result. A win advances to the next round and pays
 * that round's bet into the pot; the last win returns the whole pot, adds the
 * flat win bonus and refunds part of every swap bought during the tournament.
 * Any loss ends the tournament and keeps the pot. Missing gold for the next bet
 * also ends it, because every round must be funded before it starts.
 */
export function commitTournamentRound(
  store: MetaStore,
  run: MetaRun,
  relay: RelayResult,
): TournamentResolution {
  const tournament = tournamentOf(run)
  if (tournament.finished) throw new Error('tournament is already finished')

  const round = run.round
  const size = lineSize(round)
  tournament.results.push({ round, size, winner: relay.winner })

  if (relay.winner === 'enemy') {
    tournament.finished = true
    tournament.wonAll = false
    tournament.stopped = 'loss'
    tournament.payout = 0
    store.recordRound(run)
    return {
      round,
      winner: relay.winner,
      pot: tournament.pot,
      payout: 0,
      finished: true,
      wonAll: false,
      roundAdvanced: false,
      stopped: 'loss',
    }
  }

  if (round >= tournamentRounds()) {
    const swapRefund = Math.floor(
      percentOf(tournament.swapSpent ?? 0, balance.economy.tournamentSwapRefundPercent),
    )
    const payout = tournament.pot + balance.economy.tournamentWinBonus + swapRefund
    store.state.gold += payout
    tournament.payout = payout
    tournament.finished = true
    tournament.wonAll = true
    tournament.stopped = undefined
    store.recordRound(run)
    return {
      round,
      winner: relay.winner,
      pot: tournament.pot,
      payout,
      finished: true,
      wonAll: true,
      roundAdvanced: false,
      stopped: null,
    }
  }

  const bet = tournamentBet()
  if (store.state.gold < bet) {
    tournament.finished = true
    tournament.wonAll = false
    tournament.stopped = 'not-enough-gold'
    tournament.payout = 0
    store.recordRound(run)
    return {
      round,
      winner: relay.winner,
      pot: tournament.pot,
      payout: 0,
      finished: true,
      wonAll: false,
      roundAdvanced: false,
      stopped: 'not-enough-gold',
    }
  }

  store.state.gold -= bet
  tournament.pot += bet
  beginRound(run, round + 1)
  store.recordRound(run)

  return {
    round,
    winner: relay.winner,
    pot: tournament.pot,
    payout: 0,
    finished: false,
    wonAll: false,
    roundAdvanced: true,
    stopped: null,
  }
}

/** Random reroll of a random player slot, or a reroll to the chosen faction. */
export function swapTournamentCard(
  store: MetaStore,
  run: MetaRun,
  kind: TournamentSwapKind,
  faction?: Faction,
): TournamentSwapResult {
  const tournament = tournamentOf(run)
  const cost =
    kind === 'random'
      ? balance.economy.swapRandomCost
      : balance.economy.swapFactionCost
  const gold = store.state.gold

  if (tournament.finished) {
    return { ok: false, reason: 'finished', cost, gold }
  }

  const limit = balance.tournament.swapsPerRound[kind]
  if (tournament.swaps[kind] >= limit) {
    return { ok: false, reason: 'limit', cost, gold }
  }

  if (gold < cost) {
    return { ok: false, reason: 'not-enough-gold', cost, gold }
  }

  const line = run.dungeon.cards
  if (line.length === 0) {
    return { ok: false, reason: 'no-active-run', cost, gold }
  }

  const rng = mulberry32(run.seed + run.round + tournament.roll)
  const slot = Math.floor(rng() * line.length)
  const pool = regularPool()
  const candidates =
    kind === 'faction' && faction
      ? pool.filter((card) => card.faction === faction)
      : pool
  const card = candidates[Math.floor(rng() * candidates.length)]

  if (!card) {
    return { ok: false, reason: 'no-candidate', cost, gold }
  }

  line[slot] = rented(
    card,
    borrowedLevel(run.round),
    slot,
    `t${run.round}s${tournament.roll}`,
  )
  tournament.roll += 1
  tournament.swaps[kind] += 1
  tournament.swapSpent = (tournament.swapSpent ?? 0) + cost
  store.state.gold = gold - cost
  store.save()

  return { ok: true, reason: null, cost, gold: store.state.gold }
}
