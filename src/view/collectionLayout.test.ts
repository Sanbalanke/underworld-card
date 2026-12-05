import { describe, expect, it } from 'vitest'
import type { OwnedCard } from '../engine/meta.ts'
import {
  COMBAT_CLASSES,
  FACTIONS,
  type Card,
  type CombatClass,
  type Faction,
} from '../engine/types.ts'
import {
  buildCollectionRows,
  cardLayerY,
  clampScroll,
  collectionGeometry,
  collectionPanelRect,
  collectionScrollIndicator,
  dragScroll,
} from './collectionLayout.ts'

function makeCard(
  faction: Faction,
  cls: CombatClass,
  index: number,
): Card {
  return {
    id: `${faction}-${cls}-${index}`,
    faction,
    cls,
    name: `${faction} ${cls}`,
    isBoss: cls === 'boss',
    levels: [
      { atk: 1, hp: 10, art: `art/${faction}-${cls}-1.png` },
      { atk: 2, hp: 20, art: `art/${faction}-${cls}-2.png` },
      { atk: 3, hp: 30, art: `art/${faction}-${cls}-3.png` },
    ],
  }
}

function fullRoster(): Card[] {
  return FACTIONS.flatMap((faction, factionIndex) =>
    COMBAT_CLASSES.map((cls, classIndex) =>
      makeCard(faction, cls, factionIndex * 10 + classIndex),
    ),
  )
}

function owned(cardId: string): OwnedCard {
  return { cardId, level: 1, xp: 0 }
}

describe('collection layout', () => {
  it('lays out four faction rows with the fixed class order', () => {
    const rows = buildCollectionRows(fullRoster())

    expect(rows.map((row) => row.faction)).toEqual([
      'light',
      'darkness',
      'horde',
      'demon',
    ])

    for (const row of rows) {
      expect(row.cells.map((cell) => cell.cls)).toEqual([
        'warrior',
        'archer',
        'mage',
        'rider',
        'boss',
      ])
    }
  })

  it('always keeps five columns per faction even with a sparse roster', () => {
    const rows = buildCollectionRows([makeCard('light', 'warrior', 0)])

    expect(rows).toHaveLength(4)
    for (const row of rows) {
      expect(row.cells).toHaveLength(5)
    }
  })

  it('shows empty slots for missing normal cards and chains for locked bosses', () => {
    const roster = fullRoster()
    const rows = buildCollectionRows(roster, [
      owned('light-warrior-0'),
      owned('light-boss-4'),
    ])

    const light = rows.find((row) => row.faction === 'light')
    const darkness = rows.find((row) => row.faction === 'darkness')

    expect(light?.cells[0].kind).toBe('owned')
    expect(light?.cells[1].kind).toBe('empty')
    expect(light?.cells[4].kind).toBe('owned')
    expect(darkness?.cells[0].kind).toBe('empty')
    expect(darkness?.cells[4].kind).toBe('locked')
    expect(darkness?.cells[4].card?.isBoss).toBe(true)
  })

  it('clamps card scrolling and keeps the right panel fixed', () => {
    const geometry = collectionGeometry(4)
    const panel = collectionPanelRect()

    expect(geometry.maxScroll).toBeGreaterThan(0)
    expect(clampScroll(-100, geometry.maxScroll)).toBe(0)
    expect(clampScroll(99999, geometry.maxScroll)).toBe(geometry.maxScroll)
    expect(cardLayerY(0)).toBe(0)
    expect(cardLayerY(geometry.maxScroll)).toBe(-geometry.maxScroll)

    // Scrolling only offsets the card layer; the inspector rect never changes.
    expect(collectionPanelRect()).toEqual(panel)
    expect(panel.x).toBeGreaterThan(geometry.gridLeft)
  })

  it('turns an upward drag into downward scrolling within the limits', () => {
    const geometry = collectionGeometry(4)

    expect(dragScroll(0, 500, 400, geometry.maxScroll)).toBe(100)
    expect(dragScroll(0, 500, 900, geometry.maxScroll)).toBe(0)
    expect(dragScroll(geometry.maxScroll, 500, 100, geometry.maxScroll)).toBe(
      geometry.maxScroll,
    )
  })

  it('moves the scroll thumb with the clamped offset', () => {
    const geometry = collectionGeometry(4)
    const top = collectionScrollIndicator(0, geometry.maxScroll, geometry)
    const bottom = collectionScrollIndicator(
      geometry.maxScroll,
      geometry.maxScroll,
      geometry,
    )

    expect(top.visible).toBe(true)
    expect(bottom.visible).toBe(true)
    expect(top.thumbHeight).toBeGreaterThan(0)
    expect(bottom.thumbY).toBeGreaterThan(top.thumbY)
    expect(bottom.thumbY + bottom.thumbHeight).toBeLessThanOrEqual(
      bottom.trackY + bottom.trackHeight,
    )
  })

  it('does not show a scrollbar when all rows fit', () => {
    const geometry = collectionGeometry(1)
    const indicator = collectionScrollIndicator(0, geometry.maxScroll, geometry)

    expect(geometry.maxScroll).toBe(0)
    expect(indicator.visible).toBe(false)
  })
})
