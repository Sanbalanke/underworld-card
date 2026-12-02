import { describe, expect, it } from 'vitest'
import type { Combatant } from './combat.ts'
import { createDungeon, playDungeonRound } from './dungeon.ts'
import {
  MetaStore,
  SAVE_KEY,
  SAVE_VERSION,
  createMetaRun,
  createNewGame,
  loadGame,
  saveGame,
  type MetaState,
  type StorageLike,
} from './meta.ts'
import type { RunCard } from './runStats.ts'

function fakeStorage(
  initial: Record<string, string> = {},
): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))

  return {
    data,
    getItem(key: string): string | null {
      return data.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      data.set(key, value)
    },
    removeItem(key: string): void {
      data.delete(key)
    },
  }
}

function card(overrides: Partial<RunCard> = {}): RunCard {
  return {
    cardId: 'a',
    faction: 'light',
    cls: 'warrior',
    atk: 1000,
    maxHp: 100,
    hp: 100,
    isBoss: false,
    ...overrides,
  }
}

function enemy(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'enemy',
    faction: 'light',
    cls: 'warrior',
    atk: 1,
    maxHp: 100,
    hp: 100,
    ...overrides,
  }
}

describe('meta save/load', () => {
  it('round-trips a meta state through the v1 save slot', () => {
    const storage = fakeStorage()
    const state: MetaState = {
      version: SAVE_VERSION,
      gold: 123,
      stones: 4,
      owned: [{ cardId: 'a', level: 2, xp: 45 }],
      unlockedBosses: ['boss'],
      squad: ['a', 'a'],
      run: null,
    }

    saveGame(state, storage)

    expect(SAVE_KEY).toBe('underworld-card-save-v1')
    expect(storage.data.has(SAVE_KEY)).toBe(true)

    const loaded = loadGame(storage)
    expect(loaded.warning).toBeNull()
    expect(loaded.state).toEqual(state)
  })

  it('starts a new game when the save slot is empty', () => {
    const loaded = loadGame(fakeStorage())

    expect(loaded.warning).toBeNull()
    expect(loaded.state).toEqual(createNewGame())
  })

  it('autosaves after every player decision', () => {
    const storage = fakeStorage()
    const store = new MetaStore(createNewGame(), storage)

    store.decide((state) => {
      state.gold += 50
      state.stones += 1
    })

    const loaded = loadGame(storage)
    expect(loaded.state.gold).toBe(createNewGame().gold + 50)
    expect(loaded.state.stones).toBe(1)
  })
})

describe('meta run persistence', () => {
  it('resumes a mid-run dungeon from the same round after reload', () => {
    const storage = fakeStorage()
    const dungeon = createDungeon([
      card({ cardId: 'a' }),
      card({ cardId: 'b' }),
    ])
    const store = new MetaStore(createNewGame(), storage)

    store.decide((state) => {
      state.run = createMetaRun(dungeon)
    })

    playDungeonRound(dungeon, 'a', enemy())
    store.recordRound(createMetaRun(dungeon))

    expect(dungeon.round).toBe(2)

    const reloaded = MetaStore.load(storage)
    expect(reloaded.warning).toBeNull()
    expect(reloaded.state.run?.round).toBe(2)
    expect(reloaded.state.run?.dungeon.round).toBe(2)
    expect(reloaded.state.run?.dungeon.cards.find((item) => item.cardId === 'a')?.hp).toBe(99)

    const resumed = reloaded.state.run!.dungeon
    const next = playDungeonRound(resumed, 'b', enemy())
    expect(next.round).toBe(2)
  })

  it('writes the run only after a round is resolved, so reload cannot replay it', () => {
    const storage = fakeStorage()
    const dungeon = createDungeon([card({ cardId: 'a' })])
    const store = new MetaStore(createNewGame(), storage)

    store.decide((state) => {
      state.run = createMetaRun(dungeon)
    })

    const beforeRound = MetaStore.load(storage)
    expect(beforeRound.state.run?.round).toBe(1)

    playDungeonRound(dungeon, 'a', enemy())
    store.recordRound(createMetaRun(dungeon))

    const afterRound = MetaStore.load(storage)
    expect(afterRound.state.run?.round).toBe(2)
    expect(afterRound.state.run?.dungeon.results).toHaveLength(1)
    expect(afterRound.state.run?.dungeon.results[0].round).toBe(1)

    const resumed = afterRound.state.run!.dungeon
    expect(playDungeonRound(resumed, 'a', enemy()).round).toBe(2)
  })
})

describe('meta corrupted saves', () => {
  it('falls back to a fresh game with a warning on invalid JSON', () => {
    const storage = fakeStorage({ [SAVE_KEY]: '{not json' })

    const loaded = loadGame(storage)

    expect(loaded.state).toEqual(createNewGame())
    expect(loaded.warning).toMatch(/corrupted/i)
    expect(loaded.warning).toMatch(/starting a new game/i)
  })

  it('falls back to a fresh game with a warning on an invalid shape', () => {
    const storage = fakeStorage({
      [SAVE_KEY]: JSON.stringify({ version: SAVE_VERSION, gold: 'lots' }),
    })

    const loaded = loadGame(storage)

    expect(loaded.state).toEqual(createNewGame())
    expect(loaded.warning).toMatch(/corrupted or incompatible/i)
  })

  it('falls back to a fresh game with a warning on an unsupported version', () => {
    const storage = fakeStorage({
      [SAVE_KEY]: JSON.stringify({ ...createNewGame(), version: SAVE_VERSION + 1 }),
    })

    const loaded = loadGame(storage)

    expect(loaded.state).toEqual(createNewGame())
    expect(loaded.warning).toMatch(/unsupported save version/i)
  })

  it('rejects a run snapshot whose round does not match the dungeon', () => {
    const dungeon = createDungeon([card({ cardId: 'a' })])
    const state = createNewGame()
    state.run = { ...createMetaRun(dungeon), round: dungeon.round + 99 }
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    const loaded = MetaStore.load(storage)

    expect(loaded.warning).toMatch(/corrupted or incompatible/i)
    expect(loaded.state).toEqual(createNewGame())
  })
})
