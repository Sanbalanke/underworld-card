import { describe, expect, it } from 'vitest'
import {
  createCombat,
  runCombat,
  type Combatant,
} from '../engine/combat.ts'
import type { SideNames } from './presentation.ts'
import { summarizeCombat } from './results.ts'

const names: SideNames = { player: 'Игрок', enemy: 'Враг' }

function fighter(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'card',
    faction: 'horde',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    ...overrides,
  }
}

describe('summarizeCombat', () => {
  it('returns null while the combat is still running', () => {
    const state = createCombat(fighter(), fighter({ cardId: 'other' }))
    expect(summarizeCombat(state, names)).toBeNull()
  })

  it('summarizes the winner, ticks and per-side stats', () => {
    const state = runCombat(
      fighter({ cardId: 'a', atk: 50 }),
      fighter({ cardId: 'b', atk: 1, maxHp: 10, hp: 10 }),
    )

    const summary = summarizeCombat(state, names)
    expect(summary).not.toBeNull()
    expect(summary!.winner).toBe('player')
    expect(summary!.winnerName).toBe('Игрок')
    expect(summary!.ticks).toBe(1)
    expect(summary!.rows).toEqual([
      { side: 'player', name: 'Игрок', dealt: 50, effective: 10, taken: 0 },
      { side: 'enemy', name: 'Враг', dealt: 0, effective: 0, taken: 10 },
    ])
  })

  it('reports an enemy victory', () => {
    const state = runCombat(
      fighter({ cardId: 'a', atk: 1, maxHp: 10, hp: 10 }),
      fighter({ cardId: 'b', atk: 50 }),
    )

    expect(summarizeCombat(state, names)?.winnerName).toBe('Враг')
  })
})
