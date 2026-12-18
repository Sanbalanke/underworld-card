import { describe, expect, it } from 'vitest'
import type { Combatant } from '../engine/combat.ts'
import {
  autoPlayDiceDuel,
  createDiceCombat,
} from '../engine/diceCombat.ts'
import type { SideNames } from './presentation.ts'
import { summarizeDiceCombat } from './results.ts'

const names: SideNames = { player: 'Игрок', enemy: 'Враг' }

function fighter(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'card',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    dmg: [8, 8],
    speed: 3,
    ...overrides,
  }
}

describe('summarizeDiceCombat', () => {
  it('returns null while the duel is still in planning', () => {
    const state = createDiceCombat(fighter(), fighter({ cardId: 'other' }), {
      seed: 42,
    })
    expect(summarizeDiceCombat(state, names)).toBeNull()
  })

  it('summarizes the winner, resolved rounds and per-side stats', () => {
    const state = createDiceCombat(
      fighter({
        cardId: 'a',
        atk: 50,
        dmg: [50, 50],
        maxHp: 500,
        hp: 500,
        speed: 8,
      }),
      fighter({
        cardId: 'b',
        atk: 1,
        dmg: [1, 1],
        maxHp: 10,
        hp: 10,
        speed: 2,
      }),
      { seed: 42 },
    )
    autoPlayDiceDuel(state)

    const summary = summarizeDiceCombat(state, names)
    expect(summary).not.toBeNull()
    expect(summary!.winner).toBe('player')
    expect(summary!.winnerName).toBe('Игрок')
    expect(summary!.ticks).toBe(state.round)
    expect(summary!.rows).toEqual([
      { side: 'player', name: 'Игрок', ...state.stats.player },
      { side: 'enemy', name: 'Враг', ...state.stats.enemy },
    ])
  })

  it('reports an enemy victory', () => {
    const state = createDiceCombat(
      fighter({
        cardId: 'a',
        atk: 1,
        dmg: [1, 1],
        maxHp: 10,
        hp: 10,
        speed: 2,
      }),
      fighter({
        cardId: 'b',
        atk: 50,
        dmg: [50, 50],
        maxHp: 500,
        hp: 500,
        speed: 8,
      }),
      { seed: 42 },
    )
    autoPlayDiceDuel(state)

    expect(summarizeDiceCombat(state, names)?.winnerName).toBe('Враг')
  })
})
