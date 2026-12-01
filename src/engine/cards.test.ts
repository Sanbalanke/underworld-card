import { describe, expect, it } from 'vitest'
import {
  COMBAT_CLASSES,
  FACTIONS,
  type Card,
  type CardLevel,
  type CombatClass,
  type Faction,
} from './types.ts'
import { CardValidationError, loadCards, parseCards } from './cards.ts'

function validCard(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'test-card',
    faction: 'light',
    cls: 'warrior',
    name: 'Тестовый боец',
    isBoss: false,
    levels: [{ atk: 5, hp: 30, art: 'art/test-card-1.png' }],
    ...overrides,
  }
}

function issuesOf(data: unknown): string[] {
  try {
    parseCards(data)
  } catch (error) {
    expect(error).toBeInstanceOf(CardValidationError)
    return (error as CardValidationError).issues
  }
  throw new Error('parseCards did not throw')
}

describe('loadCards', () => {
  it('loads all 20 prototype cards from cards.json', () => {
    const cards = loadCards()
    expect(cards).toHaveLength(20)
  })

  it('has unique ids', () => {
    const ids = loadCards().map((card) => card.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives every card three evolution levels', () => {
    for (const card of loadCards()) {
      expect(card.levels, card.id).toHaveLength(3)
    }
  })

  it('covers every faction and class', () => {
    const cards = loadCards()
    for (const faction of FACTIONS) {
      expect(cards.some((card) => card.faction === faction), faction).toBe(true)
    }
    for (const cls of COMBAT_CLASSES) {
      expect(cards.some((card) => card.cls === cls), cls).toBe(true)
    }
  })

  it('marks exactly one boss card per faction', () => {
    const cards = loadCards()
    for (const faction of FACTIONS) {
      const bosses = cards.filter((card) => card.faction === faction && card.isBoss)
      expect(bosses, faction).toHaveLength(1)
    }
  })
})

describe('parseCards', () => {
  it('returns a typed card for valid data', () => {
    const [card] = parseCards([validCard()])
    expect(card.id).toBe('test-card')
    expect(card.faction).toBe('light')
    expect(card.cls).toBe('warrior')
    expect(card.isBoss).toBe(false)
    expect(card.levels[0]).toEqual({ atk: 5, hp: 30, art: 'art/test-card-1.png' })
  })

  it('accepts every faction × class pair', () => {
    const cards = FACTIONS.flatMap((faction) =>
      COMBAT_CLASSES.map((cls) => validCard({ id: `${faction}-${cls}`, faction, cls })),
    )
    expect(parseCards(cards)).toHaveLength(FACTIONS.length * COMBAT_CLASSES.length)
  })

  it('exposes Card, CardLevel, Faction and CombatClass types', () => {
    const faction: Faction = 'demon'
    const cls: CombatClass = 'rider'
    const level: CardLevel = { atk: 7, hp: 40, art: 'art/demon-rider-1.png' }
    const card: Card = { id: 'demon-rider', faction, cls, name: 'Тест', isBoss: true, levels: [level] }

    expect(card.faction).toBe('demon')
    expect(card.cls).toBe('rider')
    expect(card.levels).toEqual([level])
  })

  it('rejects non-array input', () => {
    const issues = issuesOf({ cards: [] })
    expect(issues).toEqual(['cards: expected an array'])
  })

  it('rejects non-object cards with a readable path', () => {
    const issues = issuesOf([validCard(), 'nope', null])
    expect(issues).toContain('cards[1]: expected an object')
    expect(issues).toContain('cards[2]: expected an object')
  })

  it('rejects duplicate ids', () => {
    const issues = issuesOf([validCard(), validCard()])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain('cards[1].id: duplicate id "test-card"')
  })

  it('rejects an unknown faction', () => {
    const issues = issuesOf([validCard({ faction: 'pirates' })])
    expect(issues[0]).toContain('cards[0].faction')
    expect(issues[0]).toContain('pirates')
  })

  it('rejects an unknown class', () => {
    const issues = issuesOf([validCard({ cls: 'rogue' })])
    expect(issues[0]).toContain('cards[0].cls')
    expect(issues[0]).toContain('rogue')
  })

  it('rejects empty required strings', () => {
    const issues = issuesOf([
      validCard({ id: '   ' }),
      validCard({ id: 'second', name: '' }),
    ])
    expect(issues).toContain('cards[0].id: expected a non-empty string')
    expect(issues).toContain('cards[1].name: expected a non-empty string')
  })

  it('rejects a non-boolean isBoss', () => {
    const issues = issuesOf([validCard({ isBoss: 'yes' })])
    expect(issues[0]).toContain('cards[0].isBoss: expected a boolean')
  })

  it('rejects non-array or empty levels', () => {
    expect(issuesOf([validCard({ levels: {} })])).toContain(
      'cards[0].levels: expected an array',
    )
    expect(issuesOf([validCard({ levels: [] })])).toContain(
      'cards[0].levels: expected at least one level',
    )
  })

  it('rejects a non-object level', () => {
    const issues = issuesOf([validCard({ levels: [42] })])
    expect(issues[0]).toContain('cards[0].levels[0]: expected an object')
  })

  it.each([
    ['zero', 0],
    ['negative', -3],
    ['fractional', 2.5],
    ['string', '10'],
    ['null', null],
  ])('rejects %s atk/hp values', (_label, value) => {
    const issues = issuesOf([
      validCard({
        levels: [
          { atk: value, hp: value, art: 'art/x.png' },
        ],
      }),
    ])
    expect(issues.some((issue) => issue.startsWith('cards[0].levels[0].atk:'))).toBe(true)
    expect(issues.some((issue) => issue.startsWith('cards[0].levels[0].hp:'))).toBe(true)
  })

  it('rejects missing or empty art', () => {
    const issues = issuesOf([
      validCard({ levels: [{ atk: 1, hp: 1, art: '  ' }] }),
    ])
    expect(issues).toContain('cards[0].levels[0].art: expected a non-empty string')
  })

  it('aggregates several issues instead of stopping at the first', () => {
    const issues = issuesOf([
      validCard({ id: '', faction: 'nope', cls: 'nope' }),
      validCard({ id: 'ok', levels: [{ atk: 0, hp: 0, art: '' }] }),
    ])
    expect(issues.length).toBeGreaterThanOrEqual(5)
  })

  it('formats a readable multi-line error message', () => {
    try {
      parseCards([validCard({ cls: 'rogue' })])
    } catch (error) {
      expect(error).toBeInstanceOf(CardValidationError)
      expect((error as CardValidationError).message).toContain('Invalid cards.json:')
      expect((error as CardValidationError).message).toContain('cards[0].cls')
      return
    }
    throw new Error('parseCards did not throw')
  })
})
