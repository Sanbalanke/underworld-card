import { balance } from './balance.ts'
import { percentOf } from './percent.ts'
import type { Combatant } from './combat.ts'

export const ARTIFACT_IDS = [
  'vitality',
  'sharpening',
  'regeneration',
  'thorns',
] as const

export type ArtifactId = (typeof ARTIFACT_IDS)[number]

export type ArtifactLoadout = readonly ArtifactId[]

export function hasArtifact(loadout: ArtifactLoadout, id: ArtifactId): boolean {
  return loadout.includes(id)
}

/**
 * Pre-combat hook: vitality raises max and current hp by the configured
 * percentage, sharpening raises attack. Returns a new combatant, so the
 * source is never mutated and repeated preparations from the same source
 * stay identical.
 */
export function applyPreCombat<T extends Combatant>(
  combatant: T,
  loadout: ArtifactLoadout,
): T {
  const prepared: T = { ...combatant }

  if (hasArtifact(loadout, 'vitality')) {
    const bonus = Math.floor(
      percentOf(prepared.maxHp, balance.artifacts.vitality.maxHpPercent),
    )
    prepared.maxHp += bonus
    if (prepared.hp > 0) prepared.hp += bonus
  }

  if (hasArtifact(loadout, 'sharpening')) {
    const bonus = balance.artifacts.sharpening.atk
    prepared.atk += bonus
    if (prepared.dmg) {
      prepared.dmg = [prepared.dmg[0] + bonus, prepared.dmg[1] + bonus]
    }
  }

  return prepared
}

/**
 * Post-round hook: regeneration heals a living card up to its max hp.
 * Returns the amount actually restored.
 */
export function applyPostRound<T extends Combatant>(
  combatant: T,
  loadout: ArtifactLoadout,
): number {
  if (!hasArtifact(loadout, 'regeneration')) return 0
  if (combatant.hp <= 0) return 0

  const heal = Math.floor(
    percentOf(combatant.maxHp, balance.artifacts.regeneration.healAfterRoundPercent),
  )
  const before = combatant.hp
  combatant.hp = Math.min(combatant.maxHp, combatant.hp + heal)
  return combatant.hp - before
}

/**
 * Thorns hook: damage reflected to the attacker. The value is derived from
 * effective incoming damage, so overkill never inflates the reflection.
 */
export function reflectDamage(
  incomingDamage: number,
  loadout: ArtifactLoadout,
): number {
  if (!hasArtifact(loadout, 'thorns')) return 0
  if (incomingDamage <= 0) return 0

  return Math.floor(
    percentOf(incomingDamage, balance.artifacts.thorns.reflectPercent),
  )
}
