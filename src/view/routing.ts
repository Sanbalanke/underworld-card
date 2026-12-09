import { balance } from '../engine/balance.ts'
import type { MetaState } from '../engine/meta.ts'

/** Single source of scene keys used by the router and scene navigation. */
export const SCENES = {
  menu: 'menu',
  squad: 'squad',
  collection: 'collection',
  shop: 'shop',
  dungeon: 'dungeon',
  tournament: 'tournament',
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
  | 'settings'
  | 'new-game'

export interface MenuAction {
  id: MenuActionId
  label: string
  /** `null` marks a stub action that does not change scenes. */
  target: SceneKey | null
  note: string | null
}

export function activeRunRound(state: MetaState): number | null {
  return state.run?.round ?? null
}

/** Menu buttons and their targets; run buttons reflect the saved run. */
export function menuActions(state: MetaState): MenuAction[] {
  const dungeonRun = state.run?.kind === 'dungeon' ? state.run : null
  const tournamentRun = state.run?.kind === 'tournament' ? state.run : null
  const bet = balance.economy.tournamentBetPerRound

  return [
    {
      id: 'dungeon',
      label:
        dungeonRun?.round != null
          ? `Продолжить забег · раунд ${dungeonRun.round}`
          : 'Новый забег',
      target: SCENES.dungeon,
      note: dungeonRun === null ? null : 'сохранённый забег',
    },
    {
      id: 'tournament',
      label:
        tournamentRun?.tournament && !tournamentRun.tournament.finished
          ? `Продолжить турнир · раунд ${tournamentRun.round}`
          : 'Турнир',
      target: SCENES.tournament,
      note:
        tournamentRun?.tournament && !tournamentRun.tournament.finished
          ? null
          : state.gold < bet
            ? `нужно ${bet} золота`
            : `ставка ${bet}`,
    },
    { id: 'squad', label: 'Отряд', target: SCENES.squad, note: null },
    { id: 'collection', label: 'Коллекция', target: SCENES.collection, note: null },
    { id: 'shop', label: 'Магазин', target: SCENES.shop, note: null },
    {
      id: 'settings',
      label: 'Настройки',
      target: null,
      note: 'в разработке',
    },
    {
      id: 'new-game',
      label: 'Сброс прогресса',
      target: null,
      note: 'сброс',
    },
  ]
}
