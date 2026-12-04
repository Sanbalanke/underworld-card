import { VIEW } from './layout.ts'

export interface UiRect {
  x: number
  y: number
  width: number
  height: number
}

/** Panel that owns the menu title, subtitle and buttons. */
export const MENU_PANEL = {
  width: 1140,
  height: 900,
} as const

/** Text boxes are generous upper bounds, not measured glyph widths. */
export const MENU_TITLE = {
  y: 150,
  fontSize: 64,
  maxWidth: 900,
} as const

export const MENU_SUBTITLE = {
  y: 214,
  height: 20,
  maxWidth: 1000,
} as const

export function menuPanelRect(): UiRect {
  return {
    x: (VIEW.W - MENU_PANEL.width) / 2,
    y: (VIEW.H - MENU_PANEL.height) / 2,
    width: MENU_PANEL.width,
    height: MENU_PANEL.height,
  }
}

export function menuTitleRect(): UiRect {
  return {
    x: (VIEW.W - MENU_TITLE.maxWidth) / 2,
    y: MENU_TITLE.y - MENU_TITLE.fontSize / 2,
    width: MENU_TITLE.maxWidth,
    height: MENU_TITLE.fontSize,
  }
}

export function menuSubtitleRect(): UiRect {
  return {
    x: (VIEW.W - MENU_SUBTITLE.maxWidth) / 2,
    y: MENU_SUBTITLE.y - MENU_SUBTITLE.height / 2,
    width: MENU_SUBTITLE.maxWidth,
    height: MENU_SUBTITLE.height,
  }
}

/** Inclusive containment check for layout smoke tests. */
export function containsRect(outer: UiRect, inner: UiRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}
