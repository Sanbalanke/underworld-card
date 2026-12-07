import { describe, expect, it } from 'vitest'
import rawBalance from '../../balance.json'
import {
  CANCELLED_BY,
  COMBAT_ORDERS,
  POT_PAYOUTS,
  ROTATIONS,
  balance,
  loadBalance,
} from './balance.ts'
import { COMBAT_CLASSES, FACTIONS } from './types.ts'

function collectNumbers(value: unknown): number[] {
  if (typeof value === 'number') return [value]
  if (Array.isArray(value)) return value.flatMap(collectNumbers)
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap(collectNumbers)
  }
  return []
}

describe('balance config', () => {
  it('is the same object as balance.json', () => {
    expect(balance).toEqual(rawBalance)
    expect(loadBalance()).toBe(balance)
  })

  it('keeps every number finite', () => {
    const numbers = collectNumbers(balance)
    expect(numbers.length).toBeGreaterThan(0)
    for (const value of numbers) expect(Number.isFinite(value), String(value)).toBe(true)
  })

  it('reads combat settings from the config', () => {
    expect(balance.combat.tickMs).toBe(rawBalance.combat.tickMs)
    expect(balance.combat.defaultSeed).toBe(rawBalance.combat.defaultSeed)
    expect(COMBAT_ORDERS).toContain(balance.combat.order)
  })

  it('has a full square class matrix', () => {
    expect(Object.keys(balance.matrix).sort()).toEqual([...COMBAT_CLASSES].sort())
    for (const attacker of COMBAT_CLASSES) {
      const row = balance.matrix[attacker]
      expect(Object.keys(row).sort()).toEqual([...COMBAT_CLASSES].sort())
      for (const defender of COMBAT_CLASSES) {
        expect(Number.isFinite(row[defender]), `${attacker}->${defender}`).toBe(true)
        expect(row[defender]).toBeGreaterThan(0)
      }
    }
  })

  it('defines exactly the four faction traits', () => {
    expect(Object.keys(balance.traits).sort()).toEqual([...FACTIONS].sort())
    expect(balance.traits.light.type).toBe('suppressEnemyTrait')
    expect(balance.traits.darkness.type).toBe('revive')
    expect(balance.traits.horde.type).toBe('berserk')
    expect(balance.traits.demon.type).toBe('steal')
  })

  it('keeps trait percentages within sane bounds', () => {
    expect(balance.traits.darkness.hpPercent).toBeGreaterThan(0)
    expect(balance.traits.darkness.hpPercent).toBeLessThanOrEqual(100)
    expect(balance.traits.demon.hpPercent).toBeGreaterThan(0)
    expect(balance.traits.horde.missingStepPercent).toBeGreaterThan(0)
    expect(balance.traits.horde.missingStepPercent).toBeLessThanOrEqual(100)
  })

  it('uses only known cancel reasons for demon steal', () => {
    expect(balance.traits.demon.cancelledBy.length).toBeGreaterThan(0)
    for (const reason of balance.traits.demon.cancelledBy) {
      expect(CANCELLED_BY).toContain(reason)
    }
  })

  it('has ascending xp thresholds and the prototype hit-xp modifiers', () => {
    const thresholds = balance.xp.thresholds
    expect(thresholds.length).toBeGreaterThan(0)
    for (let index = 1; index < thresholds.length; index++) {
      expect(thresholds[index]).toBeGreaterThan(thresholds[index - 1])
    }
    expect(balance.xp.perHit).toBeGreaterThan(0)
    expect(balance.xp.evacuateBonus).toBeGreaterThan(0)
    expect(balance.xp.bossClearBonus).toBeGreaterThan(0)
    expect(balance.xp.ratePerDamage).toBe(0)
    expect(balance.xp.clearDeathPenalty).toBe(0)
    expect(balance.xp.failPenalty).toBe(0)
  })

  it('declares known tournament and dungeon modes', () => {
    expect(POT_PAYOUTS).toContain(balance.tournament.potPayout)
    expect(ROTATIONS).toContain(balance.dungeon.rotation)
    expect(balance.tournament.roundSizes.length).toBeGreaterThan(0)
    expect(balance.dungeon.rounds).toBeGreaterThan(0)
    expect(balance.dungeon.bossRound).toBeGreaterThan(balance.dungeon.rounds)
  })

  it('deploys the player boss card only on the boss round', () => {
    expect(balance.dungeon.bossCardDeployRound).toBe(balance.dungeon.bossRound)
    expect(balance.dungeon.bossCardDeployRound).toBeGreaterThan(balance.dungeon.rounds)
  })
})
