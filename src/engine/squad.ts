import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import type { OwnedCard } from './meta.ts'
import type { RunCard } from './runStats.ts'
import { COMBAT_CLASSES, FACTIONS, type Card, type CombatClass, type Faction } from './types.ts'

function asCombatClass(value: string): CombatClass {
  if (!(COMBAT_CLASSES as readonly string[]).includes(value)) {
    throw new Error(`unknown squad slot class: ${value}`)
  }
  return value as CombatClass
}

/**
 * Slot order in a squad: two warriors, two archers, two mages, two riders,
 * then the boss. The list lives in `balance.json` and is the source of truth
 * for validation and for the view's slot order.
 */
export const SQUAD_SLOT_CLASSES: readonly CombatClass[] = balance.squad.slots.map(asCombatClass)

export const SQUAD_SIZE = SQUAD_SLOT_CLASSES.length

/** A squad is a fixed-length list of card ids; null means an empty slot. */
export type Squad = (string | null)[]

export type SquadIssueCode =
  | 'size'
  | 'empty'
  | 'unknown-card'
  | 'wrong-class'
  | 'not-boss'
  | 'over-capacity'

export interface SquadIssue {
  /** Slot index, or null when the whole shape is wrong. */
  slot: number | null
  code: SquadIssueCode
  message: string
}

export class SquadValidationError extends Error {
  readonly issues: SquadIssue[]

  constructor(issues: SquadIssue[]) {
    super(`Invalid squad:\n- ${issues.map((issue) => issue.message).join('\n- ')}`)
    this.name = 'SquadValidationError'
    this.issues = issues
  }
}

export function squadFilledCount(squad: readonly (string | null)[]): number {
  return squad.reduce((count, cardId) => count + (cardId === null ? 0 : 1), 0)
}

/**
 * Structural validation for a partial squad: the array keeps its nine class
 * slots, empty slots are allowed, and every filled slot must hold a known card
 * of the matching class. The boss slot is optional; filling it still requires a
 * boss card. Class capacity (2/2/2/2/1) cannot be exceeded, including through
 * a hand-edited save. Duplicate card ids are allowed: the run layer
 * distinguishes them with `instanceId`.
 */
export function squadIssues(
  squad: readonly (string | null)[],
  cards: readonly Card[] = loadCards(),
): SquadIssue[] {
  const issues: SquadIssue[] = []

  if (squad.length !== SQUAD_SIZE) {
    issues.push({
      slot: null,
      code: 'size',
      message: `squad must have ${SQUAD_SIZE} slots, got ${squad.length}`,
    })
  }

  const byId = new Map(cards.map((card) => [card.id, card]))
  const limit = Math.min(squad.length, SQUAD_SIZE)

  for (let slot = 0; slot < limit; slot += 1) {
    const expected = SQUAD_SLOT_CLASSES[slot]
    const cardId = squad[slot]

    if (cardId === null) continue

    const card = byId.get(cardId)
    if (!card) {
      issues.push({
        slot,
        code: 'unknown-card',
        message: `slot ${slot} references unknown card ${cardId}`,
      })
      continue
    }

    if (card.cls !== expected) {
      issues.push({
        slot,
        code: 'wrong-class',
        message: `slot ${slot} expects ${expected}, got ${card.cls} (${cardId})`,
      })
      continue
    }

    if (expected === 'boss' && !card.isBoss) {
      issues.push({
        slot,
        code: 'not-boss',
        message: `slot ${slot} expects a boss card, got ${cardId}`,
      })
    }
  }

  const capacity = new Map<CombatClass, number>()
  for (const cls of SQUAD_SLOT_CLASSES) {
    capacity.set(cls, (capacity.get(cls) ?? 0) + 1)
  }

  const counts = new Map<CombatClass, number>()
  for (const cardId of squad.slice(0, limit)) {
    if (cardId === null) continue
    const card = byId.get(cardId)
    if (!card) continue
    counts.set(card.cls, (counts.get(card.cls) ?? 0) + 1)
  }

  for (const [cls, count] of counts) {
    const max = capacity.get(cls) ?? 0
    if (count > max) {
      issues.push({
        slot: null,
        code: 'over-capacity',
        message: `too many ${cls} cards: ${count}/${max}`,
      })
    }
  }

  return issues
}

/** Validation of the complete 2/2/2/2/1 lineup, used for status and hints. */
export function fullSquadIssues(
  squad: readonly (string | null)[],
  cards: readonly Card[] = loadCards(),
): SquadIssue[] {
  const issues = squadIssues(squad, cards)
  const limit = Math.min(squad.length, SQUAD_SIZE)

  for (let slot = 0; slot < limit; slot += 1) {
    if (squad[slot] === null) {
      issues.push({
        slot,
        code: 'empty',
        message: `slot ${slot} (${SQUAD_SLOT_CLASSES[slot]}) is empty`,
      })
    }
  }

  return issues
}

export function validateSquad(
  squad: readonly (string | null)[],
  cards: readonly Card[] = loadCards(),
): void {
  const issues = squadIssues(squad, cards)
  if (issues.length > 0) throw new SquadValidationError(issues)
}

export function validateFull(
  squad: readonly (string | null)[],
  cards: readonly Card[] = loadCards(),
): void {
  const issues = fullSquadIssues(squad, cards)
  if (issues.length > 0) throw new SquadValidationError(issues)
}

export function isSquadComplete(
  squad: readonly (string | null)[],
  cards: readonly Card[] = loadCards(),
): boolean {
  return fullSquadIssues(squad, cards).length === 0
}

/** A dungeon run needs any structurally valid squad with at least one card. */
export function canEnterDungeon(
  squad: readonly (string | null)[],
  cards: readonly Card[] = loadCards(),
): boolean {
  return (
    squadFilledCount(squad) >= balance.squad.minToEnter &&
    squadIssues(squad, cards).length === 0
  )
}

/**
 * Factions whose boss is in the squad. Those factions activate their traits
 * for the player in `createDungeon` through the boss `RunCard.isBoss` flag.
 */
export function bannerFactions(
  squad: readonly (string | null)[],
  cards: readonly Card[] = loadCards(),
): Faction[] {
  const byId = new Map(cards.map((card) => [card.id, card]))
  const present = new Set<Faction>()

  for (const cardId of squad) {
    if (cardId === null) continue
    const card = byId.get(cardId)
    if (card?.isBoss) present.add(card.faction)
  }

  return FACTIONS.filter((faction) => present.has(faction))
}

/** Unique id for a card instance inside a run: the slot disambiguates duplicates. */
export function instanceId(cardId: string, slot: number): string {
  return `${cardId}#${slot}`
}

/** Recovers the collection card id from a run instance id (`cardId#slot`). */
export function baseCardId(instance: string): string {
  const separator = instance.lastIndexOf('#')
  return separator < 0 ? instance : instance.slice(0, separator)
}

/**
 * Converts a valid meta squad into run cards. Empty slots (including the
 * optional boss slot) are skipped. `createDungeon` requires unique card ids,
 * so duplicates are emitted as `cardId#slot`.
 */
export function squadRunCards(
  squad: readonly (string | null)[],
  owned: readonly OwnedCard[],
  cards: readonly Card[] = loadCards(),
): RunCard[] {
  validateSquad(squad, cards)

  const definitions = new Map(cards.map((card) => [card.id, card]))
  const ownedById = new Map(owned.map((item) => [item.cardId, item]))
  const result: RunCard[] = []

  squad.forEach((cardId, slot) => {
    if (cardId === null) return

    const card = definitions.get(cardId)
    if (!card) throw new Error(`unknown card: ${cardId}`)

    const item = ownedById.get(cardId)
    if (!item) throw new Error(`squad card is not owned: ${cardId}`)

    const stats = card.levels[item.level - 1] ?? card.levels[0]

    result.push({
      cardId: instanceId(cardId, slot),
      faction: card.faction,
      cls: card.cls,
      atk: stats.atk,
      maxHp: stats.hp,
      hp: stats.hp,
      dmg: stats.dmg,
      speed: stats.speed,
      level: item.level,
      isBoss: card.isBoss,
    })
  })

  return result
}
