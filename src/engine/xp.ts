import { balance } from './balance.ts'

/**
 * Prototype XP (XP-01): one point per landed hit. Hits are counted from the
 * `hit` combat events by `runStats.ts`; this helper only applies the rate.
 */
export function xpFromHits(hits: number): number {
  return hits * balance.xp.perHit
}

/**
 * 🔒 FULL: XP earned from effective damage. In the prototype the rate is 0,
 * so damage never grants XP; the full model will opt back in through balance.
 */
export function xpFromDamage(effectiveDamage: number): number {
  return Math.floor(effectiveDamage * balance.xp.ratePerDamage)
}

/** Level reached at the given total XP. Thresholds are cumulative. */
export function levelFromXp(xp: number): number {
  let level = 1
  for (const threshold of balance.xp.thresholds) {
    if (xp < threshold) break
    level += 1
  }
  return level
}

/** Lowest XP value still belonging to the given level. */
export function levelFloor(level: number): number {
  let floor = 0
  let current = 1

  for (const threshold of balance.xp.thresholds) {
    current += 1
    if (current > level) break
    floor = threshold
  }

  return floor
}

/**
 * Applies an XP delta without de-leveling: the result never drops below the
 * floor of the level the card currently has.
 */
export function applyXpDelta(currentXp: number, delta: number): number {
  const next = currentXp + delta
  const floor = levelFloor(levelFromXp(currentXp))
  return Math.max(next, floor)
}
