import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import type { Combatant } from './combat.ts'
import { createDungeon, playDungeonRound } from './dungeon.ts'
import {
  MetaStore,
  SAVE_KEY,
  SAVE_RESET_WARNING,
  SAVE_VERSION,
  createMetaRun,
  createNewGame,
  loadGame,
  saveGame,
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
  it('round-trips a meta state through the v3 save slot', () => {
    const storage = fakeStorage()
    const state = createNewGame()
    state.gold = 123
    state.stones = 4
    state.owned[0] = { ...state.owned[0], level: 2, xp: 45 }
    state.unlockedBosses = [state.owned[0].cardId]
    state.squad[1] = null

    saveGame(state, storage)

    expect(SAVE_KEY).toBe('underworld-card-save-v1')
    expect(SAVE_VERSION).toBe(3)
    expect(storage.data.has(SAVE_KEY)).toBe(true)

    const raw = JSON.parse(storage.data.get(SAVE_KEY)!) as { version: number }
    expect(raw.version).toBe(SAVE_VERSION)

    const loaded = loadGame(storage)
    expect(loaded.warning).toBeNull()
    expect(loaded.state).toEqual(state)
  })

  it('stamps every write with the current save version', () => {
    const storage = fakeStorage()
    const state = createNewGame()
    state.version = 1

    saveGame(state, storage)

    const raw = JSON.parse(storage.data.get(SAVE_KEY)!) as { version: number }
    expect(raw.version).toBe(3)

    const loaded = loadGame(storage)
    expect(loaded.warning).toBeNull()
    expect(loaded.state.version).toBe(SAVE_VERSION)
  })

  it('starts a new game when the save slot is empty', () => {
    const loaded = loadGame(fakeStorage())

    expect(loaded.warning).toBeNull()
    expect(loaded.state).toEqual(createNewGame())
  })

  it('creates the starter collection and a valid nine-slot squad', () => {
    const state = createNewGame()
    const cards = loadCards()
    const byId = new Map(cards.map((card) => [card.id, card]))
    const expectedPairs = [
      'light:warrior',
      'darkness:warrior',
      'light:archer',
      'horde:archer',
      'darkness:mage',
      'demon:mage',
      'horde:rider',
      'demon:rider',
      'light:boss',
    ]

    expect(state.gold).toBe(balance.economy.startGold)
    expect(state.stones).toBe(0)
    expect(balance.starter.roster).toHaveLength(9)
    expect(balance.starter.squad).toHaveLength(9)
    expect(state.owned).toHaveLength(9)
    expect(state.squad).toHaveLength(9)

    for (const cardId of [...balance.starter.roster, ...balance.starter.squad]) {
      expect(byId.has(cardId), cardId).toBe(true)
    }

    expect(state.owned.every((item) => item.level === 1 && item.xp === 0)).toBe(true)
    expect(new Set(state.owned.map((item) => item.cardId)).size).toBe(state.owned.length)

    expect(
      state.owned.map((item) => {
        const card = byId.get(item.cardId)!
        return `${card.faction}:${card.cls}`
      }),
    ).toEqual(expectedPairs)

    expect(state.squad.map((cardId) => byId.get(cardId!)?.cls)).toEqual([
      'warrior',
      'warrior',
      'archer',
      'archer',
      'mage',
      'mage',
      'rider',
      'rider',
      'boss',
    ])

    const bossCard = byId.get(state.squad[8]!)!
    expect(bossCard.isBoss).toBe(true)
    expect(bossCard.faction).toBe('light')
    expect(state.owned.filter((item) => byId.get(item.cardId)?.isBoss)).toHaveLength(1)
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

  it('notifies save listeners so the view can show the autosave indicator', () => {
    const storage = fakeStorage()
    const store = new MetaStore(createNewGame(), storage)
    let saved = 0
    const unsubscribe = store.onSave(() => {
      saved += 1
    })

    store.decide((state) => {
      state.gold += 1
    })
    expect(saved).toBe(1)

    unsubscribe()
    store.decide((state) => {
      state.gold += 1
    })
    expect(saved).toBe(1)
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
    expect(reloaded.state.run?.dungeon.cards.find((item) => item.cardId === 'a')?.hp).toBe(100)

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

describe('meta save resets', () => {
  function expectFreshReset(storage: ReturnType<typeof fakeStorage>) {
    const loaded = loadGame(storage)

    expect(loaded.state).toEqual(createNewGame())
    expect(loaded.warning).toBe(SAVE_RESET_WARNING)
    expect(storage.data.has(SAVE_KEY)).toBe(false)
    return loaded
  }

  it('discards an old v1 save with an active run', () => {
    const dungeon = createDungeon([card({ cardId: 'a' }), card({ cardId: 'b' })])
    const state = createNewGame()
    state.version = 1
    state.run = createMetaRun(dungeon)
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    expectFreshReset(storage)
  })

  it('does not resume a stuck v1 run where every card is dead', () => {
    const dungeon = createDungeon([card({ cardId: 'a' })])
    dungeon.eliminated = ['a']
    dungeon.finished = true
    const state = createNewGame()
    state.version = 1
    state.run = createMetaRun(dungeon)
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    const loaded = expectFreshReset(storage)
    expect(loaded.state.run).toBeNull()
    expect(loaded.state.owned).toEqual(createNewGame().owned)
  })

  it('starts fresh and removes the slot on invalid JSON', () => {
    const storage = fakeStorage({ [SAVE_KEY]: '{not json' })

    expectFreshReset(storage)
  })

  it('starts fresh and removes the slot on an invalid v3 shape', () => {
    const storage = fakeStorage({
      [SAVE_KEY]: JSON.stringify({ version: SAVE_VERSION, gold: 'lots' }),
    })

    expectFreshReset(storage)
  })

  it('starts fresh and removes the slot on an unsupported version', () => {
    const storage = fakeStorage({
      [SAVE_KEY]: JSON.stringify({ ...createNewGame(), version: SAVE_VERSION + 1 }),
    })

    expectFreshReset(storage)
  })

  it('rejects duplicate owned cards', () => {
    const state = createNewGame()
    state.owned.push({ ...state.owned[0] })
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    expectFreshReset(storage)
  })

  it('rejects a squad with the wrong number of slots', () => {
    const state = createNewGame()
    state.squad.pop()
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    expectFreshReset(storage)
  })

  it('rejects a squad that references an unowned card', () => {
    const state = createNewGame()
    state.squad[0] = 'not-owned'
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    expectFreshReset(storage)
  })

  it('rejects a run snapshot whose round does not match the dungeon', () => {
    const dungeon = createDungeon([card({ cardId: 'a' })])
    const state = createNewGame()
    state.run = { ...createMetaRun(dungeon), round: dungeon.round + 99 }
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    const loaded = MetaStore.load(storage)

    expect(loaded.warning).toBe(SAVE_RESET_WARNING)
    expect(loaded.state).toEqual(createNewGame())
    expect(storage.data.has(SAVE_KEY)).toBe(false)
  })
})
