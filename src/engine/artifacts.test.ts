import { describe, expect, it } from 'vitest'
import {
  ARTIFACT_IDS,
  applyPostRound,
  applyPreCombat,
  hasArtifact,
  reflectDamage,
} from './artifacts.ts'
import { balance } from './balance.ts'
import type { Combatant } from './combat.ts'

function fighter(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'test-fighter',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    ...overrides,
  }
}

describe('artifact loadout', () => {
  it('lists every artifact from balance.json', () => {
    expect([...ARTIFACT_IDS].sort()).toEqual(Object.keys(balance.artifacts).sort())
  })

  it('reports equipped artifacts', () => {
    expect(hasArtifact(['vitality', 'thorns'], 'vitality')).toBe(true)
    expect(hasArtifact(['vitality', 'thorns'], 'sharpening')).toBe(false)
    expect(hasArtifact([], 'thorns')).toBe(false)
  })
})

describe('pre-combat hook', () => {
  it('raises max and current hp by the vitality percentage', () => {
    const result = applyPreCombat(fighter(), ['vitality'])
    expect(result.maxHp).toBe(115)
    expect(result.hp).toBe(115)
  })

  it('keeps a damaged card damaged after the vitality bonus', () => {
    const result = applyPreCombat(fighter({ hp: 50 }), ['vitality'])
    expect(result.maxHp).toBe(115)
    expect(result.hp).toBe(65)
  })

  it('does not revive a dead combatant', () => {
    const result = applyPreCombat(fighter({ hp: 0 }), ['vitality'])
    expect(result.maxHp).toBe(115)
    expect(result.hp).toBe(0)
  })

  it('raises attack by the sharpening bonus', () => {
    const result = applyPreCombat(fighter(), ['sharpening'])
    expect(result.atk).toBe(12)
    expect(result.maxHp).toBe(100)
  })

  it('applies vitality and sharpening together', () => {
    const result = applyPreCombat(fighter(), ['vitality', 'sharpening'])
    expect(result).toMatchObject({ atk: 12, maxHp: 115, hp: 115 })
  })

  it('does not mutate the source combatant and returns it unchanged without artifacts', () => {
    const source = fighter()
    const result = applyPreCombat(source, [])
    expect(source).toEqual(fighter())
    expect(result).toEqual(fighter())
    expect(result).not.toBe(source)
  })

  it('prepares from the same source without stacking', () => {
    const source = fighter()
    const first = applyPreCombat(source, ['vitality', 'sharpening'])
    const second = applyPreCombat(source, ['vitality', 'sharpening'])
    expect(first).toEqual(second)
    expect(source).toEqual(fighter())
  })
})

describe('post-round hook', () => {
  it('heals the configured percentage of max hp', () => {
    const combatant = fighter({ hp: 40 })
    expect(applyPostRound(combatant, ['regeneration'])).toBe(20)
    expect(combatant.hp).toBe(60)
  })

  it('never heals above max hp', () => {
    const combatant = fighter({ hp: 90 })
    expect(applyPostRound(combatant, ['regeneration'])).toBe(10)
    expect(combatant.hp).toBe(100)
  })

  it('does nothing at full hp, on a dead card, or without the artifact', () => {
    expect(applyPostRound(fighter(), ['regeneration'])).toBe(0)

    const dead = fighter({ hp: 0 })
    expect(applyPostRound(dead, ['regeneration'])).toBe(0)
    expect(dead.hp).toBe(0)

    const wounded = fighter({ hp: 40 })
    expect(applyPostRound(wounded, [])).toBe(0)
    expect(wounded.hp).toBe(40)
  })

  it('combines with vitality by healing a percentage of the boosted max hp', () => {
    const prepared = applyPreCombat(fighter({ hp: 50 }), ['vitality'])
    expect(prepared.maxHp).toBe(115)
    expect(prepared.hp).toBe(65)
    expect(applyPostRound(prepared, ['vitality', 'regeneration'])).toBe(23)
    expect(prepared.hp).toBe(88)
  })
})

describe('thorns hook', () => {
  it('reflects the configured percentage of incoming damage', () => {
    expect(reflectDamage(170, ['thorns'])).toBe(17)
  })

  it('floors fractional reflection', () => {
    expect(reflectDamage(175, ['thorns'])).toBe(17)
    expect(reflectDamage(9, ['thorns'])).toBe(0)
  })

  it('does nothing without the artifact or for non-positive damage', () => {
    expect(reflectDamage(170, [])).toBe(0)
    expect(reflectDamage(0, ['thorns'])).toBe(0)
  })
})

describe('artifact combos', () => {
  it('applies all four artifacts through their hooks', () => {
    const prepared = applyPreCombat(fighter({ hp: 40 }), [
      'vitality',
      'sharpening',
      'regeneration',
      'thorns',
    ])

    expect(prepared).toMatchObject({ atk: 12, maxHp: 115, hp: 55 })
    expect(reflectDamage(50, ['thorns'])).toBe(5)
    expect(applyPostRound(prepared, ['regeneration'])).toBe(23)
    expect(prepared.hp).toBe(78)
  })
})
