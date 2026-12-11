import { L } from './layout.ts'

export interface UiRect {
  x: number
  y: number
  width: number
  height: number
}

/** Local card coordinates; CardView draws from (0, 0). */
export const CARD_NAME_PLATE = {
  x: 18,
  y: 18,
  width: 200,
  height: 26,
  padding: 10,
} as const

export function cardRect(): UiRect {
  return { x: 0, y: 0, width: L.cardW, height: L.cardH }
}

export function cardNamePlateRect(): UiRect {
  return {
    x: CARD_NAME_PLATE.x,
    y: CARD_NAME_PLATE.y,
    width: CARD_NAME_PLATE.width,
    height: CARD_NAME_PLATE.height,
  }
}

export function cardNameMaxWidth(): number {
  return CARD_NAME_PLATE.width - CARD_NAME_PLATE.padding * 2
}

/**
 * Illustration slot inside the card frame. The bottom edge intentionally sits
 * 12 px under the stat panel so the illustration can be cover-cropped with its
 * focus in the centre while the stats row overlaps the lower edge.
 */
export const CARD_ART_RECT = {
  x: 12,
  y: 12,
  width: L.cardW - 24,
  height: 300,
} as const

export function cardArtRect(): UiRect {
  return { ...CARD_ART_RECT }
}

/**
 * Fixed bottom-row columns shared by every card. Both owned and locked cards
 * read from this table, so the glyph/number/icon positions never depend on the
 * width of the values printed next to them.
 */
export type CardStatColumnKey = 'glyph' | 'attack' | 'health' | 'speed' | 'artifact'
export type CardStatAlign = 'center' | 'right'

export interface CardStatColumn {
  key: CardStatColumnKey
  x: number
  align: CardStatAlign
}

export const CARD_STAT_COLUMNS: Record<CardStatColumnKey, CardStatColumn> = {
  glyph: { key: 'glyph', x: 40, align: 'center' },
  attack: { key: 'attack', x: 112, align: 'right' },
  health: { key: 'health', x: 172, align: 'right' },
  speed: { key: 'speed', x: 216, align: 'center' },
  artifact: { key: 'artifact', x: 264, align: 'center' },
}

/**
 * Returns the bottom-row columns in draw order. `locked` is intentionally
 * ignored: locked bosses draw question marks into the exact same columns.
 */
export function cardStatColumns(_locked: boolean): CardStatColumn[] {
  return [
    CARD_STAT_COLUMNS.glyph,
    CARD_STAT_COLUMNS.attack,
    CARD_STAT_COLUMNS.health,
    CARD_STAT_COLUMNS.speed,
    CARD_STAT_COLUMNS.artifact,
  ]
}

export function textOrigin(align: CardStatAlign): number {
  return align === 'right' ? 1 : 0.5
}

/**
 * Fits a card name into one line. `measure` lets the view pass Phaser's text
 * width while tests use a deterministic stand-in.
 */
export function ellipsize(
  text: string,
  maxWidth: number,
  measure: (value: string) => number,
): string {
  if (measure(text) <= maxWidth) return text

  const ellipsis = '…'
  for (let end = text.length - 1; end >= 0; end -= 1) {
    const candidate = text.slice(0, end).trimEnd() + ellipsis
    if (measure(candidate) <= maxWidth) return candidate
  }

  return ellipsis
}
