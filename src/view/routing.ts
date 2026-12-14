import { balance } from '../engine/balance.ts'
import type { MetaState } from '../engine/meta.ts'
import { t } from '../i18n.ts'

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
  { scene: SCENES.menu, get label() { return t('nav.menu') } },
  { scene: SCENES.collection, get label() { return t('nav.collection') } },
  { scene: SCENES.shop, get label() { return t('nav.shop') } },
  { scene: SCENES.squad, get label() { return t('nav.squad') } },
]

export const COMBAT_SANDBOX_LABEL = () => t('nav.combat')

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
          ? t('menu.continueRun', { round: dungeonRun.round })
          : t('menu.newRun'),
      target: SCENES.dungeon,
      note: dungeonRun === null ? null : t('menu.savedRun'),
    },
    {
      id: 'tournament',
      label:
        tournamentRun?.tournament && !tournamentRun.tournament.finished
          ? t('menu.continueTournament', { round: tournamentRun.round })
          : t('menu.tournament'),
      target: SCENES.tournament,
      note:
        tournamentRun?.tournament && !tournamentRun.tournament.finished
          ? null
          : state.gold < bet
            ? t('menu.needGold', { gold: bet })
            : t('menu.bet', { bet }),
    },
    { id: 'squad', label: t('menu.squad'), target: SCENES.squad, note: null },
    { id: 'collection', label: t('menu.collection'), target: SCENES.collection, note: null },
    { id: 'shop', label: t('menu.shop'), target: SCENES.shop, note: null },
    {
      id: 'settings',
      label: t('menu.settings'),
      target: null,
      note: t('menu.inDevelopment'),
    },
    {
      id: 'new-game',
      label: t('menu.reset'),
      target: null,
      note: t('menu.resetNote'),
    },
  ]
}
