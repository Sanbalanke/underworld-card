import { balance } from './balance.ts'
import { runCombat, type CombatState, type Side } from './combat.ts'
import {
  applyCombatToStats,
  createCardStats,
  freshCombatant,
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
  combat: CombatState
}

export interface RelayResult {
  winner: Side
  duels: RelayDuelResult[]
  stats: Record<string, RunCardStats>
}

/**
 * Tournament relay: the winner stays on the field with the remaining HP,
 * the loser is replaced by the next card at full HP. Traits are off.
 */
export function runRelay(playerCards: RunCard[], enemyCards: RunCard[], seed?: number): RelayResult {
  if (playerCards.length === 0 || enemyCards.length === 0) {
    throw new Error('relay needs at least one card on each side')
  }

  const stats: Record<string, RunCardStats> = {}
  for (const side of [playerCards, enemyCards]) {
    for (const card of side) {
      stats[card.cardId] ??= createCardStats(card.cardId)
    }
  }
  const statsFor = (cardId: string): RunCardStats => {
    stats[cardId] ??= createCardStats(cardId)
    return stats[cardId]
  }

  const duels: RelayDuelResult[] = []
  let playerIndex = 0
  let enemyIndex = 0
  let player = freshCombatant(playerCards[playerIndex])
  let enemy = freshCombatant(enemyCards[enemyIndex])

  for (;;) {
    const playerEntryHp = player.hp
    const enemyEntryHp = enemy.hp

    const combat = runCombat(player, enemy, { seed })
    const winner: Side = combat.winner ?? 'enemy'
    // The tie-break can hand the duel to a player card that also died; such a
    // card still leaves the field instead of staying at 0 hp.
    const playerDied = combat.player.hp <= 0
    const enemyDied = combat.enemy.hp <= 0

    const playerStats = statsFor(combat.player.cardId)
    const enemyStats = statsFor(combat.enemy.cardId)
    applyCombatToStats(playerStats, combat, 'player', playerDied)
    applyCombatToStats(enemyStats, combat, 'enemy', enemyDied)

    duels.push({
      duel: duels.length + 1,
      playerCardId: combat.player.cardId,
      enemyCardId: combat.enemy.cardId,
      winner,
      playerEntryHp,
      enemyEntryHp,
      combat,
    })

    if (winner === 'player') {
      enemyIndex += 1
      if (!playerDied) player = { ...player, hp: combat.player.hp }
      else playerIndex += 1

      if (enemyIndex >= enemyCards.length) {
        return { winner: 'player', duels, stats }
      }
      if (playerDied && playerIndex >= playerCards.length) {
        return { winner: 'enemy', duels, stats }
      }

      if (playerDied) player = freshCombatant(playerCards[playerIndex])
      enemy = freshCombatant(enemyCards[enemyIndex])
    } else {
      enemy = { ...enemy, hp: combat.enemy.hp }
      playerIndex += 1
      if (playerIndex >= playerCards.length) {
        return { winner: 'enemy', duels, stats }
      }
      player = freshCombatant(playerCards[playerIndex])
    }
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
    relay: runRelay(playerCards, enemyCards),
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
