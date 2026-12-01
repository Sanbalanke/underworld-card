import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import { runCombat, type Combatant } from './combat.ts'
import {
  applyXpDelta,
  grantCombatXp,
  levelFloor,
  levelFromXp,
  xpFromDamage,
  type XpLedger,
} from './xp.ts'

const [level2At, level3At] = balance.xp.thresholds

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

describe('xpFromDamage', () => {
  it('turns 170 effective damage into 17 xp', () => {
    expect(xpFromDamage(170)).toBe(17)
  })

  it('floors fractional xp', () => {
    expect(xpFromDamage(175)).toBe(17)
    expect(xpFromDamage(179)).toBe(17)
    expect(xpFromDamage(9)).toBe(0)
  })

  it('reads the rate from balance.json', () => {
    expect(xpFromDamage(250)).toBe(Math.floor(250 * balance.xp.ratePerDamage))
  })
})

describe('overkill', () => {
  it('counts only effective damage, so overkill gives no xp', () => {
    const state = runCombat(fighter({ atk: 500 }), fighter({ hp: 12 }))
    expect(state.stats.player.dealt).toBeGreaterThan(12)
    expect(state.stats.player.effective).toBe(12)
    expect(xpFromDamage(state.stats.player.effective)).toBe(1)
    expect(xpFromDamage(state.stats.player.dealt)).toBeGreaterThan(1)
  })
})

describe('grantCombatXp', () => {
  it('accumulates xp per card across fights', () => {
    const ledger: XpLedger = {}
    expect(grantCombatXp(ledger, 'a', 170)).toBe(17)
    expect(ledger.a).toBe(17)
    expect(grantCombatXp(ledger, 'a', 300)).toBe(30)
    expect(ledger.a).toBe(47)
  })

  it('keeps a separate total for every card', () => {
    const ledger: XpLedger = {}
    grantCombatXp(ledger, 'a', 170)
    grantCombatXp(ledger, 'b', 90)
    expect(ledger).toEqual({ a: 17, b: 9 })
  })

  it('starts new cards at zero', () => {
    const ledger: XpLedger = {}
    expect(grantCombatXp(ledger, 'fresh', 0)).toBe(0)
    expect(ledger.fresh).toBe(0)
  })
})

describe('levelFromXp', () => {
  it('uses the cumulative thresholds from balance.json', () => {
    expect(levelFromXp(0)).toBe(1)
    expect(levelFromXp(level2At - 1)).toBe(1)
    expect(levelFromXp(level2At)).toBe(2)
    expect(levelFromXp(level3At - 1)).toBe(2)
    expect(levelFromXp(level3At)).toBe(3)
    expect(levelFromXp(level3At + 500)).toBe(3)
  })
})

describe('levelFloor', () => {
  it('returns the xp threshold that starts each level', () => {
    expect(levelFloor(1)).toBe(0)
    expect(levelFloor(2)).toBe(level2At)
    expect(levelFloor(3)).toBe(level3At)
  })
})

describe('applyXpDelta', () => {
  it('does not de-level a card after a loss', () => {
    expect(applyXpDelta(level2At + 5, -10)).toBe(level2At)
    expect(applyXpDelta(level3At + 5, -10)).toBe(level3At)
  })

  it('keeps a level 2 card at its floor after the run fail penalty', () => {
    const result = applyXpDelta(level2At + 2, balance.xp.failPenalty)
    expect(result).toBe(level2At)
    expect(levelFromXp(result)).toBe(2)
  })

  it('never drops below zero at level 1', () => {
    expect(applyXpDelta(5, -10)).toBe(0)
    expect(applyXpDelta(0, balance.xp.failPenalty)).toBe(0)
  })
})
