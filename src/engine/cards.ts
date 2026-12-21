import { assetUrl } from '../assetUrl.ts'
import {
  COMBAT_CLASSES,
  FACTIONS,
  type Card,
  type CardLevel,
} from './types.ts'

const [rawCards, rawFactionBalance]: [unknown, unknown] =
  import.meta.env.MODE === 'test'
    ? await Promise.all([
        import('../../cards.json').then((module) => module.default as unknown),
        import('../data/factionBalance.json').then((module) => module.default as unknown),
      ])
    : await Promise.all([
        fetch(assetUrl('cards.json')).then(async (response) => {
          if (!response.ok) {
            throw new Error(`Failed to load cards.json: HTTP ${response.status}`)
          }
          return response.json() as Promise<unknown>
        }),
        fetch(assetUrl('factionBalance.json')).then(async (response) => {
          if (!response.ok) {
            throw new Error(`Failed to load factionBalance.json: HTTP ${response.status}`)
          }
          return response.json() as Promise<unknown>
        }),
      ])

export class CardValidationError extends Error {
  readonly issues: string[]

  constructor(issues: string[]) {
    super(`Invalid cards.json:\n- ${issues.join('\n- ')}`)
    this.name = 'CardValidationError'
    this.issues = issues
  }
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value)
}

function isDamageRange(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length <= 1) return false
  const [min, max] = value
  return isPositiveInteger(min) && isPositiveInteger(max) && min <= max
}

function describe(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === undefined) return 'undefined'
  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (Array.isArray(value)) return 'array'
  return 'object'
}

function parseLevel(raw: unknown, path: string, issues: string[]): CardLevel | undefined {
  if (!isRecord(raw)) {
    issues.push(`${path}: expected an object`)
    return undefined
  }

  const { atk, hp, art } = raw
  const atkOk = isPositiveInteger(atk)
  const hpOk = isPositiveInteger(hp)
  const artOk = isNonEmptyString(art)

  if (!atkOk) issues.push(`${path}.atk: expected a positive integer, got ${describe(atk)}`)
  if (!hpOk) issues.push(`${path}.hp: expected a positive integer, got ${describe(hp)}`)
  if (!artOk) issues.push(`${path}.art: expected a non-empty string`)

  if (!atkOk || !hpOk || !artOk) return undefined
  return { atk, hp, art }
}

function parseCard(
  raw: unknown,
  index: number,
  issues: string[],
  seenIds: Set<string>,
): Card | undefined {
  const path = `cards[${index}]`
  if (!isRecord(raw)) {
    issues.push(`${path}: expected an object`)
    return undefined
  }

  const { id, faction, cls, name, isBoss, levels } = raw
  const idOk = isNonEmptyString(id)
  const factionOk = isOneOf(FACTIONS, faction)
  const clsOk = isOneOf(COMBAT_CLASSES, cls)
  const nameOk = isNonEmptyString(name)
  const bossOk = typeof isBoss === 'boolean'

  if (!idOk) {
    issues.push(`${path}.id: expected a non-empty string`)
  } else if (seenIds.has(id)) {
    issues.push(`${path}.id: duplicate id ${JSON.stringify(id)}`)
  } else {
    seenIds.add(id)
  }

  if (!factionOk) {
    issues.push(`${path}.faction: expected one of ${FACTIONS.join(', ')}, got ${describe(faction)}`)
  }
  if (!clsOk) {
    issues.push(`${path}.cls: expected one of ${COMBAT_CLASSES.join(', ')}, got ${describe(cls)}`)
  }
  if (!nameOk) issues.push(`${path}.name: expected a non-empty string`)
  if (!bossOk) issues.push(`${path}.isBoss: expected a boolean, got ${describe(isBoss)}`)

  let parsedLevels: CardLevel[] | undefined
  if (!Array.isArray(levels)) {
    issues.push(`${path}.levels: expected an array`)
  } else if (levels.length === 0) {
    issues.push(`${path}.levels: expected at least one level`)
  } else {
    const result: CardLevel[] = []
    levels.forEach((level, levelIndex) => {
      const parsed = parseLevel(level, `${path}.levels[${levelIndex}]`, issues)
      if (parsed) result.push(parsed)
    })
    if (result.length === levels.length) parsedLevels = result
  }

  if (!idOk || !factionOk || !clsOk || !nameOk || !bossOk || !parsedLevels) {
    return undefined
  }

  return {
    id,
    faction,
    cls,
    name,
    isBoss,
    levels: parsedLevels,
  }
}

/** Loader-level guard: every level must point at `art/<id>-<1|2|3>.png`. */
const CARD_ART_LEVELS = ['1', '2', '3'] as const

function validateArtPaths(cards: Card[]): void {
  const issues: string[] = []

  cards.forEach((card, cardIndex) => {
    card.levels.forEach((level, levelIndex) => {
      const suffix = CARD_ART_LEVELS[levelIndex]
      const expected = suffix ? `art/${card.id}-${suffix}.png` : null
      if (expected !== null && level.art === expected) return

      issues.push(
        `cards[${cardIndex}].levels[${levelIndex}].art: expected ${JSON.stringify(expected ?? 'art/<id>-<1|2|3>.png')}, got ${JSON.stringify(level.art)}`,
      )
    })
  })

  if (issues.length > 0) throw new CardValidationError(issues)
}

export function parseCards(data: unknown): Card[] {
  if (!Array.isArray(data)) {
    throw new CardValidationError(['cards: expected an array'])
  }

  const issues: string[] = []
  const seenIds = new Set<string>()
  const cards: Card[] = []

  data.forEach((raw, index) => {
    const card = parseCard(raw, index, issues, seenIds)
    if (card) cards.push(card)
  })

  if (issues.length > 0) throw new CardValidationError(issues)
  return cards
}

/**
 * Overlays balanced per faction/class/level values onto the validated roster.
 * Identity, name and art stay in cards.json; combat numbers come from
 * factionBalance.json so the same class can differ by faction.
 */
function mergeFactionBalance(cards: Card[]): Card[] {
  const table = rawFactionBalance as unknown
  if (!isRecord(table)) {
    throw new CardValidationError(['factionBalance: expected an object'])
  }

  const issues: string[] = []
  const merged = cards.map((card) => {
    const factionEntry = table[card.faction]
    const classEntry = isRecord(factionEntry) ? factionEntry[card.cls] : undefined
    const rawLevels = isRecord(classEntry) ? classEntry.levels : undefined

    if (!Array.isArray(rawLevels)) {
      issues.push(`factionBalance.${card.faction}.${card.cls}.levels: expected an array`)
      return card
    }

    if (rawLevels.length < card.levels.length) {
      issues.push(
        `factionBalance.${card.faction}.${card.cls}.levels: expected at least ${card.levels.length} levels`,
      )
      return card
    }

    const levels = card.levels.map((level, index) => {
      const path = `factionBalance.${card.faction}.${card.cls}.levels[${index}]`
      const raw = rawLevels[index]
      if (!isRecord(raw)) {
        issues.push(`${path}: expected an object`)
        return level
      }

      const { atk, hp, speed, dmg } = raw
      const atkOk = isPositiveInteger(atk)
      const hpOk = isPositiveInteger(hp)
      const speedOk = isPositiveInteger(speed)

      if (!atkOk) issues.push(`${path}.atk: expected a positive integer, got ${describe(atk)}`)
      if (!hpOk) issues.push(`${path}.hp: expected a positive integer, got ${describe(hp)}`)
      if (!speedOk) issues.push(`${path}.speed: expected a positive integer, got ${describe(speed)}`)

      if (!isDamageRange(dmg)) {
        issues.push(`${path}.dmg: expected an ascending positive integer range, got ${describe(dmg)}`)
        return level
      }

      if (!atkOk || !hpOk || !speedOk) return level
      return { ...level, atk, hp, dmg, speed }
    })

    return { ...card, levels }
  })

  if (issues.length > 0) throw new CardValidationError(issues)
  return merged
}

export function loadCards(): Card[] {
  const cards = parseCards(rawCards)
  validateArtPaths(cards)
  return mergeFactionBalance(cards)
}
