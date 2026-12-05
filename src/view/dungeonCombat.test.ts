import { describe, expect, it } from 'vitest'
import type { Combatant } from '../engine/combat.ts'
import { tick } from '../engine/combat.ts'
import {
  createDungeon,
  finishDungeonRound,
  playDungeonRound,
  prepareDungeonRound,
} from '../engine/dungeon.ts'
import type { RunCard } from '../engine/runStats.ts'

function card(overrides: Partial<RunCard> = {}): RunCard {
  return {
    cardId: 'a',
    faction: 'light',
    cls: 'warrior',
    atk: 20,
    maxHp: 100,
    hp: 100,
    isBoss: false,
    ...overrides,
  }
}

function enemy(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'enemy',
    faction: 'darkness',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    ...overrides,
  }
}

describe('animated dungeon round', () => {
  it('does not mutate the run before the duel is committed', () => {
    const state = createDungeon([card()])

    const prepared = prepareDungeonRound(state, 'a', enemy())

    expect(state.round).toBe(1)
    expect(state.results).toHaveLength(0)
    expect(state.cards[0].hp).toBe(100)
    expect(prepared.combat.tick).toBe(0)
  })

  it('commits exactly the same result as an instant engine round', () => {
    const animatedState = createDungeon([card()])
    const prepared = prepareDungeonRound(animatedState, 'a', enemy())
    while (!prepared.combat.winner) tick(prepared.combat)
    const animated = finishDungeonRound(animatedState, prepared)

    const instantState = createDungeon([card()])
    const instant = playDungeonRound(instantState, 'a', enemy())

    expect(animated.winner).toBe(instant.winner)
    expect(animated.hpAfter).toBe(instant.hpAfter)
    expect(animated.stats).toEqual(instant.stats)
    expect(animated.combat.events).toEqual(instant.combat.events)
    expect(animatedState.cards[0].hp).toBe(instantState.cards[0].hp)
    expect(animatedState.round).toBe(instantState.round)
  })
})
