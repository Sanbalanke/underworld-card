import { balance } from './balance.ts'

export type XpLedger = Record<string, number>

/** XP earned from one fight: floor(effective damage × rate). */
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

/** Adds fight XP for a card to the run ledger and returns the gained amount. */
export function grantCombatXp(
  ledger: XpLedger,
  cardId: string,
  effectiveDamage: number,
): number {
  const gained = xpFromDamage(effectiveDamage)
  ledger[cardId] = applyXpDelta(ledger[cardId] ?? 0, gained)
  return gained
}
