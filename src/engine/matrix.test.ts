import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import { multiplier } from './matrix.ts'
import { COMBAT_CLASSES, type CombatClass } from './types.ts'

const NON_BOSS_CLASSES = COMBAT_CLASSES.filter((cls) => cls !== 'boss')

const STRONG_EDGES: Array<[CombatClass, CombatClass]> = [
  ['warrior', 'rider'],
  ['rider', 'archer'],
  ['archer', 'mage'],
  ['mage', 'warrior'],
]

const MIRRORED_WEAK_EDGES: Array<[CombatClass, CombatClass]> = [
  ['warrior', 'archer'],
  ['archer', 'warrior'],
  ['mage', 'rider'],
  ['rider', 'mage'],
]

describe('multiplier', () => {
  it('returns the configured value for all 25 class pairs', () => {
    for (const attacker of COMBAT_CLASSES) {
      for (const defender of COMBAT_CLASSES) {
        expect(multiplier(attacker, defender), `${attacker}->${defender}`).toBe(
          balance.matrix[attacker][defender],
        )
      }
    }
  })

  it('has a neutral diagonal', () => {
    for (const cls of COMBAT_CLASSES) {
      expect(multiplier(cls, cls), cls).toBe(1)
    }
  })

  it('locks every cell to one of the four designed values', () => {
    const allowed = new Set([0.75, 0.8, 1, 1.2])
    for (const attacker of COMBAT_CLASSES) {
      for (const defender of COMBAT_CLASSES) {
        expect(allowed.has(multiplier(attacker, defender)), `${attacker}->${defender}`).toBe(true)
      }
    }
  })

  it('forms a closed four-step strength cycle among regular classes', () => {
    const cycle: CombatClass[] = ['warrior', 'rider', 'archer', 'mage']
    for (let index = 0; index < cycle.length; index++) {
      const attacker = cycle[index]
      const defender = cycle[(index + 1) % cycle.length]
      expect(multiplier(attacker, defender), `${attacker}->${defender}`).toBeGreaterThan(1)
    }
  })

  it('has exactly the four designed strong edges', () => {
    const strong: string[] = []
    for (const attacker of COMBAT_CLASSES) {
      for (const defender of COMBAT_CLASSES) {
        if (multiplier(attacker, defender) > 1) strong.push(`${attacker}->${defender}`)
      }
    }
    expect(strong.sort()).toEqual(STRONG_EDGES.map(([a, b]) => `${a}->${b}`).sort())
  })

  it('has exactly the designed weak edges including every class against a boss', () => {
    const expected = [
      ...MIRRORED_WEAK_EDGES.map(([a, b]) => `${a}->${b}`),
      ...NON_BOSS_CLASSES.map((cls) => `${cls}->boss`),
    ]
    const weak: string[] = []
    for (const attacker of COMBAT_CLASSES) {
      for (const defender of COMBAT_CLASSES) {
        if (multiplier(attacker, defender) < 1) weak.push(`${attacker}->${defender}`)
      }
    }
    expect(weak.sort()).toEqual(expected.sort())
  })

  it('makes a boss take reduced damage and deal neutral damage', () => {
    for (const cls of NON_BOSS_CLASSES) {
      expect(multiplier(cls, 'boss'), `${cls}->boss`).toBeLessThan(1)
      expect(multiplier('boss', cls), `boss->${cls}`).toBe(1)
    }
    expect(multiplier('boss', 'boss')).toBe(1)
  })

  it('keeps mirrored weak pairs identical', () => {
    for (const [attacker, defender] of MIRRORED_WEAK_EDGES) {
      expect(multiplier(attacker, defender)).toBe(multiplier(defender, attacker))
    }
  })

  it('gives the reverse of a strong edge a neutral multiplier', () => {
    for (const [attacker, defender] of STRONG_EDGES) {
      expect(multiplier(defender, attacker), `${defender}->${attacker}`).toBe(1)
    }
  })
})
