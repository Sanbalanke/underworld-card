import { describe, expect, it } from 'vitest'
import {
  CARD_STAT_COLUMNS,
  cardNameMaxWidth,
  cardNamePlateRect,
  cardRect,
  cardStatColumns,
  ellipsize,
  textOrigin,
} from './cardLayout.ts'

describe('card name plate', () => {
  it('stays inside the card frame with an inset', () => {
    const card = cardRect()
    const plate = cardNamePlateRect()

    expect(plate.x).toBeGreaterThanOrEqual(card.x + 12)
    expect(plate.y).toBeGreaterThanOrEqual(card.y + 12)
    expect(plate.x + plate.width).toBeLessThanOrEqual(card.x + card.width - 12)
    expect(plate.y + plate.height).toBeLessThanOrEqual(card.y + card.height - 12)
    expect(plate.width).toBeGreaterThan(0)
  })

  it('keeps short names unchanged and truncates long ones with an ellipsis', () => {
    const measure = (value: string) => value.length * 10
    const maxWidth = cardNameMaxWidth()

    expect(ellipsize('Страж', maxWidth, measure)).toBe('Страж')
    expect(ellipsize('Очень длинное имя карты', maxWidth, measure).endsWith('…')).toBe(true)
    expect(measure(ellipsize('Очень длинное имя карты', maxWidth, measure))).toBeLessThanOrEqual(
      maxWidth,
    )
  })
})

describe('fixed card stat columns', () => {
  it('uses the same columns for owned and locked cards', () => {
    const owned = cardStatColumns(false)
    const locked = cardStatColumns(true)

    expect(locked.map((column) => [column.key, column.x, column.align])).toEqual(
      owned.map((column) => [column.key, column.x, column.align]),
    )
    expect(owned.map((column) => column.key)).toEqual([
      'glyph',
      'attack',
      'health',
      'speed',
      'artifact',
    ])
  })

  it('right-aligns numbers so their width cannot move neighbours', () => {
    const byKey = CARD_STAT_COLUMNS

    expect(byKey.attack.align).toBe('right')
    expect(byKey.health.align).toBe('right')
    expect(textOrigin(byKey.attack.align)).toBe(1)
    expect(textOrigin(byKey.health.align)).toBe(1)

    expect(byKey.glyph.x).toBeLessThan(byKey.attack.x)
    expect(byKey.attack.x).toBeLessThan(byKey.health.x)
    expect(byKey.health.x).toBeLessThan(byKey.speed.x)
    expect(byKey.speed.x).toBeLessThan(byKey.artifact.x)
  })

  it('keeps locked question marks in the owned columns', () => {
    for (const column of cardStatColumns(true)) {
      expect(column.x).toBe(CARD_STAT_COLUMNS[column.key].x)
    }
  })
})
