import { describe, expect, it } from 'vitest'
import {
  cardNameMaxWidth,
  cardNamePlateRect,
  cardRect,
  ellipsize,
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
