import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import {
  applyXpDelta,
  levelFloor,
  levelFromXp,
  xpFromDamage,
  xpFromHits,
} from './xp.ts'

const [level2At, level3At] = balance.xp.thresholds

describe('xpFromHits', () => {
  it('turns three landed hits into three xp', () => {
    expect(xpFromHits(3)).toBe(3)
  })

  it('reads the per-hit rate from balance.json', () => {
    expect(xpFromHits(7)).toBe(7 * balance.xp.perHit)
    expect(xpFromHits(0)).toBe(0)
  })
})

describe('xpFromDamage', () => {
  it('is disabled in the prototype because the damage rate is zero', () => {
    expect(balance.xp.ratePerDamage).toBe(0)
    expect(xpFromDamage(170)).toBe(0)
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

  it('keeps a level 2 card at its floor after a negative delta', () => {
    const result = applyXpDelta(level2At + 2, -10)
    expect(result).toBe(level2At)
    expect(levelFromXp(result)).toBe(2)
  })

  it('never drops below zero at level 1', () => {
    expect(applyXpDelta(5, -10)).toBe(0)
    expect(applyXpDelta(0, -10)).toBe(0)
  })
})
