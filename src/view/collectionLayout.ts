import type { OwnedCard } from '../engine/meta.ts'
import {
  COMBAT_CLASSES,
  FACTIONS,
  type Card,
  type CombatClass,
  type Faction,
} from '../engine/types.ts'
import { L, VIEW } from './layout.ts'

/** Fixed class order inside every faction row. */
export const COLLECTION_CLASSES: readonly CombatClass[] = COMBAT_CLASSES
export const COLLECTION_COLUMNS = COLLECTION_CLASSES.length
export const COLLECTION_CARD_SCALE = 0.7
export const COLLECTION_CARD_W = L.cardW * COLLECTION_CARD_SCALE
export const COLLECTION_CARD_H = L.cardH * COLLECTION_CARD_SCALE
export const COLLECTION_COLUMN_GAP = L.gap * 2
export const COLLECTION_ROW_GAP = L.gap * 2
export const COLLECTION_LABEL_WIDTH = 96
export const COLLECTION_GRID_TOP = L.headerH + L.margin
export const COLLECTION_VIEW_TOP = L.headerH
export const COLLECTION_VIEW_BOTTOM = VIEW.H - L.margin
export const COLLECTION_PANEL_X = VIEW.W - L.panelW - L.edge

export type CollectionSlotKind = 'owned' | 'empty' | 'locked'

export interface CollectionCell {
  faction: Faction
  cls: CombatClass
  card: Card | null
  owned: OwnedCard | null
  /** Owned card, empty normal slot, or a chained (not yet unlocked) boss. */
  kind: CollectionSlotKind
}

export interface CollectionRow {
  faction: Faction
  cells: CollectionCell[]
}

export interface CollectionGeometry {
  columns: number
  cardWidth: number
  cardHeight: number
  columnStep: number
  rowStep: number
  gridTop: number
  gridLeft: number
  labelX: number
  viewportTop: number
  viewportBottom: number
  viewportHeight: number
  contentHeight: number
  maxScroll: number
}

export interface CollectionPanelRect {
  x: number
  y: number
  width: number
  height: number
}

export interface CollectionScrollIndicator {
  visible: boolean
  trackX: number
  trackY: number
  trackWidth: number
  trackHeight: number
  thumbY: number
  thumbHeight: number
}

/**
 * Builds the collection as four faction rows with the same five class columns
 * in a fixed order. Missing normal cards become empty slots; bosses that are
 * not owned stay behind chains.
 */
export function buildCollectionRows(
  cards: readonly Card[],
  owned: readonly OwnedCard[] = [],
): CollectionRow[] {
  const ownedById = new Map(owned.map((item) => [item.cardId, item]))

  return FACTIONS.map((faction) => ({
    faction,
    cells: COLLECTION_CLASSES.map((cls) => {
      const card =
        cards.find((item) => item.faction === faction && item.cls === cls) ?? null

      if (!card) {
        return { faction, cls, card: null, owned: null, kind: 'empty' as const }
      }

      const ownedCard = ownedById.get(card.id) ?? null
      const kind: CollectionSlotKind = ownedCard
        ? 'owned'
        : card.isBoss || cls === 'boss'
          ? 'locked'
          : 'empty'

      return { faction, cls, card, owned: ownedCard, kind }
    }),
  }))
}

export function collectionGeometry(rowCount: number): CollectionGeometry {
  const columnStep = COLLECTION_CARD_W + COLLECTION_COLUMN_GAP
  const rowStep = COLLECTION_CARD_H + COLLECTION_ROW_GAP
  const gridWidth =
    COLLECTION_COLUMNS * COLLECTION_CARD_W +
    (COLLECTION_COLUMNS - 1) * COLLECTION_COLUMN_GAP
  const areaLeft = L.margin + COLLECTION_LABEL_WIDTH
  const areaRight = COLLECTION_PANEL_X - L.edge
  const gridLeft = areaLeft + Math.max((areaRight - areaLeft - gridWidth) / 2, 0)
  const viewportTop = COLLECTION_VIEW_TOP
  const viewportBottom = COLLECTION_VIEW_BOTTOM
  const viewportHeight = viewportBottom - viewportTop
  const contentHeight =
    COLLECTION_GRID_TOP -
    viewportTop +
    (rowCount > 0 ? (rowCount - 1) * rowStep + COLLECTION_CARD_H : 0)

  return {
    columns: COLLECTION_COLUMNS,
    cardWidth: COLLECTION_CARD_W,
    cardHeight: COLLECTION_CARD_H,
    columnStep,
    rowStep,
    gridTop: COLLECTION_GRID_TOP,
    gridLeft,
    labelX: L.margin,
    viewportTop,
    viewportBottom,
    viewportHeight,
    contentHeight,
    maxScroll: Math.max(contentHeight - viewportHeight, 0),
  }
}

/** Clamps a vertical card-layer offset into the valid scroll range. */
export function clampScroll(value: number, maxScroll: number): number {
  const max = Math.max(maxScroll, 0)
  return Math.min(Math.max(value, 0), max)
}

/** Container y for the card layer; the right panel is never part of it. */
export function cardLayerY(scroll: number): number {
  return scroll === 0 ? 0 : -scroll
}

/**
 * Scroll position after dragging the card area. Dragging up (a smaller
 * pointer y) moves the content up, exactly like a touch list.
 */
export function dragScroll(
  startScroll: number,
  startY: number,
  currentY: number,
  maxScroll: number,
): number {
  return clampScroll(startScroll - (currentY - startY), maxScroll)
}

/** Right inspector rect; independent from the card scroll offset. */
export function collectionPanelRect(): CollectionPanelRect {
  return {
    x: COLLECTION_PANEL_X,
    y: 0,
    width: L.panelW,
    height: VIEW.H,
  }
}

export function collectionScrollIndicator(
  scroll: number,
  maxScroll: number,
  geometry: CollectionGeometry,
): CollectionScrollIndicator {
  const trackX = COLLECTION_PANEL_X - L.edge - 12
  const trackY = geometry.viewportTop + 16
  const trackWidth = L.scroll.width
  const trackHeight = Math.max(geometry.viewportHeight - 32, 0)
  const visible = maxScroll > 0 && trackHeight > 0

  if (!visible) {
    return {
      visible: false,
      trackX,
      trackY,
      trackWidth,
      trackHeight,
      thumbY: trackY,
      thumbHeight: 0,
    }
  }

  const ratio = geometry.viewportHeight / Math.max(geometry.contentHeight, 1)
  const thumbHeight = Math.min(Math.max(trackHeight * ratio, 48), trackHeight)
  const clamped = clampScroll(scroll, maxScroll)
  const thumbY =
    trackY + (trackHeight - thumbHeight) * (clamped / Math.max(maxScroll, 1))

  return {
    visible: true,
    trackX,
    trackY,
    trackWidth,
    trackHeight,
    thumbY,
    thumbHeight,
  }
}
