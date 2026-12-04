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
