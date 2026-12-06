import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import type { Combatant } from './combat.ts'
import { createDungeon, playDungeonRound } from './dungeon.ts'
import { MetaStore, createNewGame, type StorageLike } from './meta.ts'
import {
  SQUAD_SIZE,
  SQUAD_SLOT_CLASSES,
  SquadValidationError,
  bannerFactions,
  canEnterDungeon,
  fullSquadIssues,
  instanceId,
  isSquadComplete,
  squadIssues,
  squadRunCards,
  validateSquad,
} from './squad.ts'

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

function starterSquad(): (string | null)[] {
  return [...createNewGame().squad]
}

function enemy(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'training-dummy',
    faction: 'horde',
    cls: 'warrior',
    atk: 1000,
    maxHp: 10000,
    hp: 10000,
    ...overrides,
  }
}

describe('squad layout', () => {
  it('reads the 2/2/2/2/1 slot order from balance', () => {
    expect(SQUAD_SLOT_CLASSES).toEqual([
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
    expect(SQUAD_SIZE).toBe(balance.squad.slots.length)
  })

  it('accepts the starter squad for entry even without a boss', () => {
    const squad = starterSquad()
    expect(canEnterDungeon(squad)).toBe(true)
    expect(isSquadComplete(squad)).toBe(false)
    expect(() => validateSquad(squad)).not.toThrow()
  })

  it('rejects a squad with the wrong number of slots', () => {
    const squad = starterSquad()
    squad.pop()

    const issues = squadIssues(squad)
    expect(issues.some((issue) => issue.code === 'size')).toBe(true)
    expect(() => validateSquad(squad)).toThrow(SquadValidationError)
  })

  it('reports an empty slot only for the full 2/2/2/2/1 lineup', () => {
    const squad = starterSquad()
    squad[0] = null

    expect(isSquadComplete(squad)).toBe(false)
    expect(squadIssues(squad)).toEqual([])
    expect(canEnterDungeon(squad)).toBe(true)
    expect(fullSquadIssues(squad)[0]).toMatchObject({ slot: 0, code: 'empty' })
  })

  it('rejects a card whose class does not match the slot', () => {
    const squad = starterSquad()
    squad[0] = 'light-luchnik'

    expect(isSquadComplete(squad)).toBe(false)
    expect(squadIssues(squad)[0]).toMatchObject({ slot: 0, code: 'wrong-class' })
  })

  it('rejects an unknown card id', () => {
    const squad = starterSquad()
    squad[0] = 'missing-card'

    expect(squadIssues(squad)[0]).toMatchObject({ slot: 0, code: 'unknown-card' })
  })

  it('requires the last slot to be a real boss card when it is filled', () => {
    const squad = starterSquad()
    squad[SQUAD_SIZE - 1] = 'darkness-vladyka'
    const cards = loadCards().map((card) =>
      card.id === squad[SQUAD_SIZE - 1] ? { ...card, isBoss: false } : card,
    )

    expect(squadIssues(squad, cards).some((issue) => issue.code === 'not-boss')).toBe(
      true,
    )
  })
})

describe('squad instances', () => {
  it('gives duplicate cards unique instance ids without forbidding the repeat', () => {
    const state = createNewGame()
    const warriorId = state.squad[1]!
    state.squad[0] = warriorId

    expect(canEnterDungeon(state.squad)).toBe(true)

    const runCards = squadRunCards(state.squad, state.owned)
    expect(runCards[0].cardId).toBe(instanceId(warriorId, 0))
    expect(runCards[1].cardId).toBe(instanceId(warriorId, 1))
    expect(new Set(runCards.map((card) => card.cardId)).size).toBe(runCards.length)
    expect(() => createDungeon(runCards)).not.toThrow()
  })
})

describe('squad banners', () => {
  it('returns the factions of bosses in the squad', () => {
    const squad = starterSquad()
    squad[SQUAD_SIZE - 1] = 'darkness-vladyka'

    expect(bannerFactions(squad)).toEqual(['darkness'])
  })

  it('activates the darkness revive trait from a darkness boss banner', () => {
    const state = createNewGame()
    const bossId = 'darkness-vladyka'
    state.owned.push({ cardId: bossId, level: 1, xp: 0 })
    state.squad[SQUAD_SIZE - 1] = bossId

    const runCards = squadRunCards(state.squad, state.owned)
    const warrior = runCards.find(
      (card) => card.faction === 'darkness' && card.cls === 'warrior',
    )
    expect(warrior).toBeDefined()

    const dungeon = createDungeon(runCards)
    const result = playDungeonRound(dungeon, warrior!.cardId, enemy())

    expect(result.combat.traits.player).toContain('darkness')
    expect(
      result.combat.events.some(
        (event) => event.type === 'revive' && event.side === 'player',
      ),
    ).toBe(true)
  })
})

describe('squad persistence', () => {
  it('survives a save/load round-trip through MetaStore', () => {
    const storage = fakeStorage()
    const store = new MetaStore(createNewGame(), storage)
    store.decide((state) => {
      state.squad[0] = state.squad[1]
    })

    const loaded = MetaStore.load(storage)
    expect(loaded.warning).toBeNull()
    expect(loaded.state.squad).toEqual(store.state.squad)
    expect(loaded.state.squad[0]).toBe(loaded.state.squad[1])
  })
})
