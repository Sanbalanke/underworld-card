import { describe, expect, it } from 'vitest'
import {
  MENU_PANEL,
  containsRect,
  menuPanelRect,
  menuSubtitleRect,
  menuTitleRect,
} from './menuLayout.ts'
import { VIEW } from './layout.ts'

describe('menu layout', () => {
  it('keeps the panel inside the viewport', () => {
    const panel = menuPanelRect()

    expect(panel.x).toBeGreaterThanOrEqual(0)
    expect(panel.y).toBeGreaterThanOrEqual(0)
    expect(panel.x + panel.width).toBeLessThanOrEqual(VIEW.W)
    expect(panel.y + panel.height).toBeLessThanOrEqual(VIEW.H)
    expect(panel.width).toBe(MENU_PANEL.width)
    expect(panel.height).toBe(MENU_PANEL.height)
  })

  it('puts the title and subtitle inside the panel', () => {
    const panel = menuPanelRect()

    expect(containsRect(panel, menuTitleRect())).toBe(true)
    expect(containsRect(panel, menuSubtitleRect())).toBe(true)
  })
})
