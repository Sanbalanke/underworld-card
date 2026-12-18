import type { CombatState, Side } from '../engine/combat.ts'
import type { DiceCombatState } from '../engine/diceCombat.ts'
import type { SideNames } from './presentation.ts'

export interface ResultsRow {
  side: Side
  name: string
  dealt: number
  effective: number
  taken: number
}

export interface ResultsSummary {
  winner: Side
  winnerName: string
  ticks: number
  rows: ResultsRow[]
}

const SIDES: readonly Side[] = ['player', 'enemy']

/**
 * Builds the dice-duel summary using the same row shape as `summarizeCombat`;
 * `ticks` is the number of resolved rounds.
 */
export function summarizeDiceCombat(
  state: DiceCombatState,
  names: SideNames,
): ResultsSummary | null {
  if (!state.winner) return null

  return {
    winner: state.winner,
    winnerName: names[state.winner],
    ticks: state.round,
    rows: SIDES.map((side) => {
      const stats = state.stats[side]
      return {
        side,
        name: names[side],
        dealt: stats.dealt,
        effective: stats.effective,
        taken: stats.taken,
      }
    }),
  }
}

/** Builds the end-of-combat summary; returns null while the fight is running. */
export function summarizeCombat(
  state: CombatState,
  names: SideNames,
): ResultsSummary | null {
  if (!state.winner) return null

  return {
    winner: state.winner,
    winnerName: names[state.winner],
    ticks: state.tick,
    rows: SIDES.map((side) => {
      const stats = state.stats[side]
      return {
        side,
        name: names[side],
        dealt: stats.dealt,
        effective: stats.effective,
        taken: stats.taken,
      }
    }),
  }
}
