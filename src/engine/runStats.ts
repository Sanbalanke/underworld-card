import type { Combatant, CombatState, Side } from './combat.ts'
import type { DiceCombatState } from './diceCombat.ts'

export interface RunCard extends Combatant {
  isBoss: boolean
}

export interface RunCardStats {
  cardId: string
  fights: number
  damageDealt: number
  effectiveDamage: number
  damageTaken: number
  /** Landed `hit` events by this instance; the prototype XP-01 source. */
  hits: number
  died: boolean
}

export function createCardStats(cardId: string): RunCardStats {
  return {
    cardId,
    fights: 0,
    damageDealt: 0,
    effectiveDamage: 0,
    damageTaken: 0,
    hits: 0,
    died: false,
  }
}

export function freshCombatant(card: RunCard): Combatant {
  return {
    cardId: card.cardId,
    faction: card.faction,
    cls: card.cls,
    atk: card.atk,
    maxHp: card.maxHp,
    hp: card.maxHp,
    dmg: card.dmg,
    speed: card.speed,
    level: card.level,
  }
}

export function combatSideStats(
  combat: CombatState,
  side: Side,
): { dealt: number; effective: number; taken: number } {
  return side === 'player' ? combat.stats.player : combat.stats.enemy
}

/** Accumulates one duel into per-card stats. `died` marks a lost duel. */
export function applyCombatToStats(
  stats: RunCardStats,
  combat: CombatState,
  side: Side,
  died: boolean,
): void {
  const own = combatSideStats(combat, side)
  stats.fights += 1
  stats.damageDealt += own.dealt
  stats.effectiveDamage += own.effective
  stats.damageTaken += own.taken
  stats.hits =
    (stats.hits ?? 0) +
    combat.events.filter((event) => event.type === 'hit' && event.src === side)
      .length
  if (died) stats.died = true
}

export function applyDiceCombatToStats(
  stats: RunCardStats,
  dice: DiceCombatState,
  side: Side,
  died: boolean,
): void {
  const own = side === 'player' ? dice.stats.player : dice.stats.enemy
  stats.fights += 1
  stats.damageDealt += own.dealt
  stats.effectiveDamage += own.effective
  stats.damageTaken += own.taken
  const hits = dice.events.filter(
    (event) =>
      (event.type === 'hit' || event.type === 'riposte') &&
      event.src === side &&
      event.eff > 0,
  ).length
  stats.hits = (stats.hits ?? 0) + hits
  if (died) stats.died = true
}

export function mergeStats(target: RunCardStats, source: RunCardStats): void {
  target.fights += source.fights
  target.damageDealt += source.damageDealt
  target.effectiveDamage += source.effectiveDamage
  target.damageTaken += source.damageTaken
  target.hits = (target.hits ?? 0) + (source.hits ?? 0)
  if (source.died) target.died = true
}
