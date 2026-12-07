import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import { loadDungeonDefinitions, resolveRun, startRun } from './dungeonMeta.ts'
import { buyCard, ensureShop, listOffers, restockShop } from './economy.ts'
import {
  MetaStore,
  createNewGame,
  type MetaState,
  type StorageLike,
} from './meta.ts'
import type { DungeonRoundResult } from './dungeon.ts'
import type { RunCard } from './runStats.ts'

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>()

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

function stockIds(state: MetaState): string[] {
  return (state.shop?.offers ?? []).map((offer) => offer.cardId).sort()
}

function runCard(): RunCard {
  return {
    cardId: 'light-strazh#0',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    isBoss: false,
  }
}

function winningRound(round: number): DungeonRoundResult {
  return {
    round,
    cardId: 'light-strazh#0',
    enemyCardId: 'dummy',
    winner: 'player',
    hpBefore: 1,
    hpAfter: 1,
    healed: 0,
    stats: {
      cardId: 'light-strazh#0',
      fights: 1,
      damageDealt: 0,
      effectiveDamage: 0,
      damageTaken: 0,
      hits: 0,
      died: false,
    },
    combat: {} as DungeonRoundResult['combat'],
  }
}

describe('shop stock', () => {
  it('offers three unique unowned cards with prices from the config range', () => {
    const state = createNewGame()
    const cards = loadCards()
    const offers = listOffers(state, cards)
    const owned = new Set(state.owned.map((item) => item.cardId))
    const [minPrice, maxPrice] = balance.economy.cardPriceRange

    expect(offers).toHaveLength(balance.economy.shopSize)
    expect(new Set(offers.map((offer) => offer.cardId)).size).toBe(offers.length)
    expect(state.shop?.seed).toBeTypeOf('number')

    for (const offer of offers) {
      expect(owned.has(offer.cardId)).toBe(false)
      expect(cards.some((card) => card.id === offer.cardId)).toBe(true)
      expect(offer.price).toBeGreaterThanOrEqual(minPrice)
      expect(offer.price).toBeLessThanOrEqual(maxPrice)
      expect(offer.sold).toBe(false)
      expect(offer.owned).toBe(false)
    }
  })

  it('is deterministic for a stored seed and does not re-roll on read', () => {
    const state = createNewGame()
    const first = listOffers(state).map((offer) => [offer.cardId, offer.price])
    const second = listOffers(state).map((offer) => [offer.cardId, offer.price])

    expect(second).toEqual(first)
    expect(state.shop?.seed).toBeTypeOf('number')
  })

  it('restocks with a different deterministic roll', () => {
    const state = createNewGame()
    ensureShop(state)
    const beforeSeed = state.shop!.seed
    const before = stockIds(state)

    const shop = restockShop(state)

    expect(shop.seed).not.toBe(beforeSeed)
    expect(stockIds(state)).not.toEqual(before)
    expect(new Set(stockIds(state)).size).toBe(shop.offers.length)
  })
})

describe('buyCard', () => {
  it('blocks a purchase when gold is missing and does not spend anything', () => {
    const state = createNewGame()
    const offer = listOffers(state)[0]
    const ownedBefore = state.owned.length
    state.gold = 0

    const result = buyCard(state, offer.cardId)

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-enough-gold')
    expect(state.gold).toBe(0)
    expect(state.owned).toHaveLength(ownedBefore)
    expect(listOffers(state).find((item) => item.cardId === offer.cardId)?.sold).toBe(false)
  })

  it('charges gold once and adds the card at level 1 with 0 XP', () => {
    const state = createNewGame()
    const offer = listOffers(state)[0]
    state.gold = 1000

    const result = buyCard(state, offer.cardId)

    expect(result.ok).toBe(true)
    expect(result.reason).toBeNull()
    expect(result.price).toBe(offer.price)
    expect(state.gold).toBe(1000 - offer.price)

    const bought = state.owned.find((item) => item.cardId === offer.cardId)
    expect(bought).toEqual({ cardId: offer.cardId, level: 1, xp: 0 })

    const sold = listOffers(state).find((item) => item.cardId === offer.cardId)
    expect(sold?.sold).toBe(true)
    expect(sold?.owned).toBe(true)

    const goldAfter = state.gold
    const blocked = buyCard(state, offer.cardId)
    expect(blocked.ok).toBe(false)
    expect(blocked.reason).toBe('already-sold')
    expect(state.gold).toBe(goldAfter)
  })

  it('survives a save/load round-trip', () => {
    const storage = fakeStorage()
    const store = new MetaStore(createNewGame(), storage)
    const offer = listOffers(store.state)[0]
    store.state.gold = 1000

    const result = buyCard(store.state, offer.cardId)
    expect(result.ok).toBe(true)
    store.save()

    const loaded = MetaStore.load(storage)

    expect(loaded.warning).toBeNull()
    expect(loaded.state.gold).toBe(1000 - offer.price)
    expect(
      loaded.state.owned.find((item) => item.cardId === offer.cardId),
    ).toEqual({ cardId: offer.cardId, level: 1, xp: 0 })
    expect(
      loaded.state.shop?.offers.find((item) => item.cardId === offer.cardId)?.sold,
    ).toBe(true)
  })
})

describe('shop restock after a run', () => {
  it('rolls new stock after a cleared run and keeps the old stock on failure', () => {
    const state = createNewGame()
    ensureShop(state)
    const beforeSeed = state.shop!.seed
    const before = stockIds(state)
    const definition = loadDungeonDefinitions()[0]

    const cleared = startRun([runCard()], definition.id)
    cleared.dungeon.results = [
      winningRound(balance.dungeon.rounds),
      winningRound(balance.dungeon.bossRound),
    ]

    resolveRun(state, cleared, 'cleared')

    expect(state.shop?.seed).not.toBe(beforeSeed)
    expect(stockIds(state)).not.toEqual(before)

    const failedSeed = state.shop!.seed
    const failedStock = stockIds(state)

    const failed = startRun([runCard()], definition.id)
    failed.dungeon.results = [winningRound(1)]

    resolveRun(state, failed, 'failed')

    expect(state.shop?.seed).toBe(failedSeed)
    expect(stockIds(state)).toEqual(failedStock)
  })
})
