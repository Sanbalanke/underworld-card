import { describe, expect, it } from 'vitest'
import { loadDungeonDefinitions, resolveRun, startRun } from '../engine/dungeonMeta.ts'
import { createNewGame } from '../engine/meta.ts'
import { squadRunCards } from '../engine/squad.ts'
import {
  DEFAULT_SCENE,
  MAIN_NAV,
  SCENE_KEYS,
  SCENES,
  activeRunRound,
  menuActions,
  resolveScene,
} from './routing.ts'

describe('scene routing', () => {
  it('starts in the menu and keeps ?scene= for debugging', () => {
    expect(DEFAULT_SCENE).toBe(SCENES.menu)
    expect(resolveScene('')).toBe(SCENES.menu)
    expect(resolveScene('?scene=shop')).toBe(SCENES.shop)
    expect(resolveScene('scene=squad')).toBe(SCENES.squad)
    expect(resolveScene('?scene=unknown')).toBe(SCENES.menu)
    expect(SCENE_KEYS).toContain(SCENES.menu)
  })

  it('reaches collection, shop, squad, dungeon and tournament from the menu', () => {
    const actions = menuActions(createNewGame())
    const targets = actions
      .map((action) => action.target)
      .filter((target): target is (typeof SCENE_KEYS)[number] => target !== null)

    expect(targets).toEqual([
      SCENES.dungeon,
      SCENES.tournament,
      SCENES.squad,
      SCENES.collection,
      SCENES.shop,
    ])

    for (const target of targets) {
      expect(SCENE_KEYS).toContain(target)
      expect(target).not.toBe(SCENES.menu)
    }

    // Every scene can route back through the same menu key.
    expect(SCENES.menu).toBe(DEFAULT_SCENE)
  })
})

describe('main navigation', () => {
  it('uses one tab order: menu, collection, shop, squad', () => {
    expect(MAIN_NAV.map((item) => item.scene)).toEqual([
      SCENES.menu,
      SCENES.collection,
      SCENES.shop,
      SCENES.squad,
    ])
    expect(MAIN_NAV.map((item) => item.label)).toEqual([
      'Меню',
      'Коллекция',
      'Магазин',
      'Отряд',
    ])
  })

  it('orders menu buttons: run, tournament, squad, collection, shop, settings, reset', () => {
    const ids = menuActions(createNewGame()).map((action) => action.id)

    expect(ids).toEqual([
      'dungeon',
      'tournament',
      'squad',
      'collection',
      'shop',
      'settings',
      'new-game',
    ])
  })

  it('keeps combat out of the tabs but reachable as a debug sandbox', () => {
    expect(MAIN_NAV.some((item) => item.scene === SCENES.combat)).toBe(false)
    expect(resolveScene('?scene=combat')).toBe(SCENES.combat)
  })
})

describe('menu run action', () => {
  it('offers a new run when no run is saved', () => {
    const action = menuActions(createNewGame()).find((item) => item.id === 'dungeon')

    expect(action?.label).toBe('Новый забег')
    expect(action?.target).toBe(SCENES.dungeon)
    expect(activeRunRound(createNewGame())).toBeNull()
  })

  it('offers to continue the saved round only while a run is active', () => {
    const state = createNewGame()
    const run = startRun(
      squadRunCards(state.squad, state.owned),
      loadDungeonDefinitions()[0].id,
    )
    run.round = 5
    run.dungeon.round = 5
    state.run = run

    const action = menuActions(state).find((item) => item.id === 'dungeon')

    expect(activeRunRound(state)).toBe(5)
    expect(action?.label).toContain('Продолжить забег')
    expect(action?.label).toContain('5')
    expect(action?.target).toBe(SCENES.dungeon)
  })

  it('hides continue after a failed run clears the active snapshot', () => {
    const state = createNewGame()
    const run = startRun(
      squadRunCards(state.squad, state.owned),
      loadDungeonDefinitions()[0].id,
    )
    state.run = run
    run.dungeon.eliminated = run.dungeon.cards.map((card) => card.cardId)
    run.dungeon.finished = true

    resolveRun(state, run, 'failed')

    const action = menuActions(state).find((item) => item.id === 'dungeon')
    expect(state.run).toBeNull()
    expect(activeRunRound(state)).toBeNull()
    expect(action?.label).toBe('Новый забег')
  })
})

describe('tournament entry', () => {
  it('keeps the button active and routes to the tournament scene', () => {
    const action = menuActions(createNewGame()).find((item) => item.id === 'tournament')

    expect(action?.target).toBe(SCENES.tournament)
    expect(action?.note).toBe('ставка 100')
  })
})
