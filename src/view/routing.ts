import type { MetaState } from '../engine/meta.ts'

/** Single source of scene keys used by the router and scene navigation. */
export const SCENES = {
  menu: 'menu',
  squad: 'squad',
  collection: 'collection',
  shop: 'shop',
  dungeon: 'dungeon',
  combat: 'combat',
} as const

export type SceneKey = (typeof SCENES)[keyof typeof SCENES]

export const SCENE_KEYS: readonly SceneKey[] = Object.values(SCENES)
export const DEFAULT_SCENE: SceneKey = SCENES.menu

export interface NavItem {
  scene: SceneKey
  label: string
}

/**
 * The one tab order shared by every scene header. Combat is intentionally not
 * here: `?scene=combat` remains a debug/demo sandbox entry point only.
 */
export const MAIN_NAV: readonly NavItem[] = [
  { scene: SCENES.menu, label: 'Меню' },
  { scene: SCENES.collection, label: 'Коллекция' },
  { scene: SCENES.shop, label: 'Магазин' },
  { scene: SCENES.squad, label: 'Отряд' },
]

export const COMBAT_SANDBOX_LABEL = 'Песочница боя'

export function isSceneKey(value: string | null | undefined): value is SceneKey {
  return (
    value !== null &&
    value !== undefined &&
    (SCENE_KEYS as readonly string[]).includes(value)
  )
}

/** `?scene=` stays as a debug entry point; anything unknown opens the menu. */
export function resolveScene(search: string): SceneKey {
  const requested = new URLSearchParams(search).get('scene')
  return isSceneKey(requested) ? requested : DEFAULT_SCENE
}

export type MenuActionId =
  | 'squad'
  | 'collection'
  | 'shop'
  | 'dungeon'
  | 'tournament'
  | 'new-game'

export interface MenuAction {
  id: MenuActionId
  label: string
  /** `null` marks a stub action that does not change scenes. */
  target: SceneKey | null
  note: string | null
}

export const TOURNAMENT_STUB = 'Турнир появится в P3'

export function activeRunRound(state: MetaState): number | null {
  return state.run?.round ?? null
}

/** Menu buttons and their targets; the run button reflects the saved run. */
export function menuActions(state: MetaState): MenuAction[] {
  const round = activeRunRound(state)

  return [
    { id: 'collection', label: '→ Коллекция', target: SCENES.collection, note: null },
    { id: 'shop', label: '→ Магазин', target: SCENES.shop, note: null },
    { id: 'squad', label: '→ Отряд', target: SCENES.squad, note: null },
    {
      id: 'dungeon',
      label: round === null ? '→ Новый забег' : `Продолжить забег · раунд ${round}`,
      target: SCENES.dungeon,
      note: round === null ? null : 'сохранённый забег',
    },
    {
      id: 'tournament',
      label: '→ Турнир',
      target: null,
      note: 'в P3',
    },
    {
      id: 'new-game',
      label: 'Новая игра',
      target: null,
      note: 'сброс',
    },
  ]
}
