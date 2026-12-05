import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createCombat,
  runCombat,
  type Combatant,
} from '../engine/combat.ts'
import { CombatRunner } from './combatRunner.ts'

function fighter(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'card',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    ...overrides,
  }
}

describe('CombatRunner', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('emits engine ticks in order', () => {
    const state = createCombat(fighter(), fighter())
    const ticks: number[] = []
    const runner = new CombatRunner(state, {
      tickMs: 800,
      onTick: (current) => ticks.push(current.tick),
    })

    runner.start()
    vi.advanceTimersByTime(800 * 3)

    expect(ticks).toEqual([1, 2, 3])
    expect(state.tick).toBe(3)
    runner.stop()
  })

  it('stops after a lethal strike and notifies once', () => {
    const state = createCombat(
      fighter({ atk: 100 }),
      fighter({ atk: 100, hp: 5 }),
    )
    let finishes = 0
    const runner = new CombatRunner(state, {
      tickMs: 800,
      onFinish: () => {
        finishes += 1
      },
    })

    runner.start()
    vi.advanceTimersByTime(800)
    expect(state.winner).toBe('player')
    expect(finishes).toBe(1)

    vi.advanceTimersByTime(8000)
    expect(state.tick).toBe(1)
    expect(finishes).toBe(1)
    expect(runner.running).toBe(false)
  })

  it('changes the tick interval when the speed changes', () => {
    const state = createCombat(fighter(), fighter())
    const runner = new CombatRunner(state, { tickMs: 800 })

    runner.start()
    vi.advanceTimersByTime(800)
    expect(state.tick).toBe(1)

    runner.setSpeed(2)
    vi.advanceTimersByTime(399)
    expect(state.tick).toBe(1)
    vi.advanceTimersByTime(1)
    expect(state.tick).toBe(2)
    runner.stop()
  })

  it('plays the same result as an instant engine run for the same seed', () => {
    const seed = 99
    const played = createCombat(fighter(), fighter(), { seed })
    const instant = runCombat(fighter(), fighter(), { seed })
    const runner = new CombatRunner(played, { tickMs: 800 })

    runner.start()
    vi.advanceTimersByTime(800 * 100)

    expect(played.winner).toBe(instant.winner)
    expect(played.tick).toBe(instant.tick)
    expect(played.player.hp).toBe(instant.player.hp)
    expect(played.enemy.hp).toBe(instant.enemy.hp)
    expect(played.events).toEqual(instant.events)
  })
})
