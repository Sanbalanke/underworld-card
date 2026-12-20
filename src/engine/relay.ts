import { applyPreCombat, type ArtifactLoadout } from './artifacts.ts'
import { balance } from './balance.ts'
import type { Side } from './combat.ts'
import {
  autoPlayDiceDuel,
  createDiceCombat,
  type DiceCombatState,
} from './diceCombat.ts'
import type {
  MetaTournamentDuelState,
  MetaTournamentRelayState,
} from './meta.ts'
import {
  applyDiceCombatToStats,
  createCardStats,
  type RunCard,
  type RunCardStats,
} from './runStats.ts'

export interface RelayDuelResult {
  duel: number
  playerCardId: string
  enemyCardId: string
  winner: Side
  playerEntryHp: number
  enemyEntryHp: number
  dice: DiceCombatState
}

export interface RelayResult {
  winner: Side
  duels: RelayDuelResult[]
  stats: Record<string, RunCardStats>
}

export interface RelayOptions {
  seed?: number
  playerArtifacts?: ArtifactLoadout
  enemyArtifacts?: ArtifactLoadout
}

export function createRelayState(): MetaTournamentRelayState {
  return {
    playerIndex: 0,
    enemyIndex: 0,
    duel: 1,
    playerStamina: {},
    stats: {},
    duels: [],
    current: null,
    winner: null,
  }
}

function statsFor(
  relay: MetaTournamentRelayState,
  cardId: string,
): RunCardStats {
  relay.stats[cardId] ??= createCardStats(cardId)
  return relay.stats[cardId]
}

/**
 * Creates the dice duel for the current active pair. Traits are off (T-15),
 * stamina is carried per player fighter and HP comes from the roster cards.
 */
export function beginRelayDuel(
  relay: MetaTournamentRelayState,
  playerCards: RunCard[],
  enemyCards: RunCard[],
  options: RelayOptions = {},
): MetaTournamentDuelState {
  if (relay.winner !== null) {
    throw new Error('relay is already finished')
  }
  if (relay.current) return relay.current

  const player = playerCards[relay.playerIndex]
  const enemy = enemyCards[relay.enemyIndex]
  if (!player || !enemy) {
    throw new Error('relay has no active fighters')
  }

  const seed = (options.seed ?? balance.combat.defaultSeed) + relay.duel
  const startingStamina =
    relay.playerStamina[player.cardId] ?? balance.dice.maxStamina
  const dice = createDiceCombat(
    { ...player, hp: player.hp },
    { ...enemy, hp: enemy.hp },
    {
      seed,
      playerTraits: [],
      enemyTraits: [],
      playerArtifacts: options.playerArtifacts ?? [],
      enemyArtifacts: options.enemyArtifacts ?? [],
      traitsDisabled: true,
      playerStamina: startingStamina,
    },
  )
  relay.current = {
    playerEntryHp: player.hp,
    enemyEntryHp: enemy.hp,
    dice,
  }
  return relay.current
}

/**
 * Commits the finished current duel: writes surviving HP and stamina back to
 * the roster, advances the losing side, and starts the next duel (or marks the
 * relay winner once one side runs out of fighters).
 */
export function finishRelayDuel(
  relay: MetaTournamentRelayState,
  playerCards: RunCard[],
  enemyCards: RunCard[],
  options: RelayOptions = {},
): void {
  const current = relay.current
  if (!current) return
  const dice = current.dice
  if (dice.winner === null) return

  const player = playerCards[relay.playerIndex]
  const enemy = enemyCards[relay.enemyIndex]
  if (!player || !enemy) {
    throw new Error('relay has no active fighters')
  }

  const winner = dice.winner
  const playerDied = dice.player.hp <= 0 || dice.dead.player
  const enemyDied = dice.enemy.hp <= 0 || dice.dead.enemy

  player.hp = Math.max(0, dice.player.hp)
  enemy.hp = Math.max(0, dice.enemy.hp)
  relay.playerStamina[player.cardId] = Math.max(0, dice.stamina)
  applyDiceCombatToStats(
    statsFor(relay, player.cardId),
    dice,
    'player',
    playerDied,
  )
  applyDiceCombatToStats(
    statsFor(relay, enemy.cardId),
    dice,
    'enemy',
    enemyDied,
  )
  relay.duels.push({
    duel: relay.duel,
    playerCardId: player.cardId,
    enemyCardId: enemy.cardId,
    winner,
    playerEntryHp: current.playerEntryHp,
    enemyEntryHp: current.enemyEntryHp,
  })
  relay.current = null

  if (winner === 'player') {
    relay.enemyIndex += 1
    if (playerDied) relay.playerIndex += 1
    if (relay.enemyIndex >= enemyCards.length) {
      relay.winner = 'player'
      return
    }
    if (playerDied && relay.playerIndex >= playerCards.length) {
      relay.winner = 'enemy'
      return
    }
  } else {
    relay.playerIndex += 1
    if (relay.playerIndex >= playerCards.length) {
      relay.winner = 'enemy'
      return
    }
  }

  relay.duel += 1
  beginRelayDuel(relay, playerCards, enemyCards, options)
}

/** Headless relay playback (simulation/tests): auto-plays every dice duel. */
export function runRelay(
  playerCards: RunCard[],
  enemyCards: RunCard[],
  options: RelayOptions = {},
): RelayResult {
  if (playerCards.length === 0 || enemyCards.length === 0) {
    throw new Error('relay needs at least one card on each side')
  }

  const playerArtifacts = options.playerArtifacts ?? []
  const enemyArtifacts = options.enemyArtifacts ?? []
  const players = playerCards.map((card) =>
    applyPreCombat({ ...card, hp: card.maxHp }, playerArtifacts),
  )
  const enemies = enemyCards.map((card) =>
    applyPreCombat({ ...card, hp: card.maxHp }, enemyArtifacts),
  )
  const relay = createRelayState()

  const stats: Record<string, RunCardStats> = {}
  for (const side of [players, enemies]) {
    for (const card of side) {
      stats[card.cardId] ??= createCardStats(card.cardId)
    }
  }
  const statsForCard = (cardId: string): RunCardStats => {
    stats[cardId] ??= createCardStats(cardId)
    return stats[cardId]
  }

  const duels: RelayDuelResult[] = []
  const relayOptions: RelayOptions = {
    ...options,
    playerArtifacts,
    enemyArtifacts,
  }

  while (relay.winner === null) {
    const current = beginRelayDuel(relay, players, enemies, relayOptions)
    autoPlayDiceDuel(current.dice)
    const dice = current.dice
    finishRelayDuel(relay, players, enemies, relayOptions)
    const record = relay.duels[relay.duels.length - 1]
    if (!record) throw new Error('relay duel was not recorded')
    duels.push({
      duel: record.duel,
      playerCardId: record.playerCardId,
      enemyCardId: record.enemyCardId,
      winner: record.winner,
      playerEntryHp: record.playerEntryHp,
      enemyEntryHp: record.enemyEntryHp,
      dice,
    })
  }

  for (const [cardId, cardStats] of Object.entries(relay.stats)) {
    const target = statsForCard(cardId)
    target.fights += cardStats.fights
    target.damageDealt += cardStats.damageDealt
    target.effectiveDamage += cardStats.effectiveDamage
    target.damageTaken += cardStats.damageTaken
    target.hits += cardStats.hits
    if (cardStats.died) target.died = true
  }

  return {
    winner: relay.winner ?? 'enemy',
    duels,
    stats,
  }
}

export interface TournamentRoundResult {
  round: number
  size: number
  relay: RelayResult
}

export interface TournamentState {
  roundIndex: number
  results: TournamentRoundResult[]
  finished: boolean
  wonAll: boolean
}

export function createTournament(): TournamentState {
  return { roundIndex: 0, results: [], finished: false, wonAll: false }
}

/**
 * Plays the next tournament round. Sizes come from balance.tournament.roundSizes
 * (1v1 → 2v2 → 3v3); a single loss ends the run because the pot needs all three wins.
 */
export function playTournamentRound(
  state: TournamentState,
  playerCards: RunCard[],
  enemyCards: RunCard[],
  options: RelayOptions = {},
): TournamentRoundResult {
  if (state.finished) throw new Error('tournament is already finished')

  const size = balance.tournament.roundSizes[state.roundIndex]
  if (size === undefined) throw new Error('no tournament rounds left')
  if (playerCards.length !== size || enemyCards.length !== size) {
    throw new Error(`tournament round expects ${size}v${size}`)
  }

  const result: TournamentRoundResult = {
    round: state.roundIndex + 1,
    size,
    relay: runRelay(playerCards, enemyCards, options),
  }
  state.results.push(result)

  if (result.relay.winner === 'enemy') {
    state.finished = true
    state.wonAll = false
    return result
  }

  state.roundIndex += 1
  if (state.roundIndex >= balance.tournament.roundSizes.length) {
    state.finished = true
    state.wonAll = true
  }

  return result
}
