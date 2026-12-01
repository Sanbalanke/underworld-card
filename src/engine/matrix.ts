import { balance } from './balance.ts'
import type { CombatClass } from './types.ts'

/**
 * Damage multiplier applied when `attacker` hits `defender`.
 * The matrix lives in balance.json and must not be modified in code.
 */
export function multiplier(attacker: CombatClass, defender: CombatClass): number {
  return balance.matrix[attacker][defender]
}
