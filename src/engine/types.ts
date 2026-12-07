export const FACTIONS = ['light', 'darkness', 'horde', 'demon'] as const

export type Faction = (typeof FACTIONS)[number]

export const COMBAT_CLASSES = ['warrior', 'archer', 'mage', 'rider', 'boss'] as const

export type CombatClass = (typeof COMBAT_CLASSES)[number]

export interface CardLevel {
  /** Mean attack, used as the fixed-damage value and random-mode fallback. */
  atk: number
  hp: number
  art: string
  /** Inclusive random damage range from factionBalance.json. */
  dmg?: [number, number]
  /** Explicit initiative speed from factionBalance.json. */
  speed?: number
}

export interface Card {
  id: string
  faction: Faction
  cls: CombatClass
  name: string
  isBoss: boolean
  levels: CardLevel[]
}
