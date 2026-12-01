export const FACTIONS = [
  'light',
  'darkness',
  'horde',
  'beasts',
  'demon',
  'bandits',
] as const

export type Faction = (typeof FACTIONS)[number]

export const COMBAT_CLASSES = ['warrior', 'archer', 'mage', 'rider'] as const

export type CombatClass = (typeof COMBAT_CLASSES)[number]

export interface CardLevel {
  atk: number
  hp: number
  art: string
}

export interface Card {
  id: string
  faction: Faction
  cls: CombatClass
  name: string
  isBoss: boolean
  levels: CardLevel[]
}
