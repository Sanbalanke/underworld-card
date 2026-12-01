import { describe, expect, it } from 'vitest'
import type { Combatant } from './combat.ts'
import {
  DeploymentError,
  availableCardIds,
  canDeployCard,
  createDungeon,
  playDungeonRound,
  type DungeonState,
} from './dungeon.ts'
import type { RunCard } from './runStats.ts'

function card(overrides: Partial<RunCard> = {}): RunCard {
  return {
    cardId: 'a',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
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

describe('dungeon rounds', () => {
  it('carries remaining hp across three rounds for a surviving card', () => {
    const state = createDungeon([card({ cardId: 'a', atk: 1000 })])
    const toughEnemy = () => enemy({ atk: 10, maxHp: 1000, hp: 1000 })

    playDungeonRound(state, 'a', toughEnemy())
    playDungeonRound(state, 'a', toughEnemy())
    playDungeonRound(state, 'a', toughEnemy())

    expect(state.results.map((result) => result.hpBefore)).toEqual([100, 90, 80])
    expect(state.results.map((result) => result.hpAfter)).toEqual([90, 80, 70])
    expect(state.cards[0].hp).toBe(70)
    expect(state.round).toBe(4)
    expect(state.stats.a).toMatchObject({
      fights: 3,
      effectiveDamage: 3000,
      damageTaken: 30,
      died: false,
    })
  })

  it('sends the next card in fresh after a death', () => {
    const state = createDungeon([
      card({ cardId: 'a', atk: 5, maxHp: 20 }),
      card({ cardId: 'b', atk: 1000, maxHp: 100 }),
    ])

    const first = playDungeonRound(state, 'a', enemy({ atk: 1000, maxHp: 1000, hp: 1000 }))
    expect(first.winner).toBe('enemy')
    expect(first.hpAfter).toBe(0)
    expect(state.eliminated).toContain('a')
    expect(state.activeCardId).toBeNull()

    const second = playDungeonRound(state, 'b', enemy({ atk: 1, maxHp: 1000, hp: 1000 }))
    expect(second.hpBefore).toBe(100)
    expect(second.winner).toBe('player')
    expect(state.stats.a.died).toBe(true)
    expect(state.stats.b.fights).toBe(1)
  })

  it('eliminates a card that dies on the same tick it wins the tie-break', () => {
    const state = createDungeon([
      card({ cardId: 'a', atk: 1000, maxHp: 10 }),
      card({ cardId: 'b', atk: 1000 }),
    ])

    const first = playDungeonRound(state, 'a', enemy({ atk: 1000, maxHp: 10, hp: 10 }))
    expect(first.winner).toBe('player')
    expect(first.hpAfter).toBe(0)
    expect(state.eliminated).toContain('a')
    expect(state.stats.a.died).toBe(true)
    expect(state.activeCardId).toBeNull()

    const second = playDungeonRound(state, 'b', enemy({ atk: 1, maxHp: 1000, hp: 1000 }))
    expect(second.hpBefore).toBe(100)
    expect(second.winner).toBe('player')
  })

  it('rejects unknown and eliminated cards', () => {
    const state = createDungeon([
      card({ cardId: 'a', atk: 5, maxHp: 20 }),
      card({ cardId: 'b', atk: 1000 }),
    ])

    expect(() => playDungeonRound(state, 'nope', enemy())).toThrow(DeploymentError)
    playDungeonRound(state, 'a', enemy({ atk: 1000, maxHp: 1000, hp: 1000 }))

    expect(() => playDungeonRound(state, 'a', enemy())).toThrow(/eliminated/)
  })
})

describe('dungeon rotation', () => {
  it('returns a benched card only after every other card has fought', () => {
    const state = createDungeon([
      card({ cardId: 'a', atk: 1000 }),
      card({ cardId: 'b', atk: 1000 }),
      card({ cardId: 'c', atk: 1000 }),
    ])
    const easy = () => enemy({ atk: 1, maxHp: 1000, hp: 1000 })

    playDungeonRound(state, 'a', easy())
    playDungeonRound(state, 'b', easy())

    expect(canDeployCard(state, 'a')).toBe(false)
    expect(availableCardIds(state)).toContain('c')
    expect(() => playDungeonRound(state, 'a', easy())).toThrow(DeploymentError)

    playDungeonRound(state, 'c', easy())

    expect(canDeployCard(state, 'a')).toBe(true)
    expect(canDeployCard(state, 'b')).toBe(false)
    expect(canDeployCard(state, 'c')).toBe(true)

    playDungeonRound(state, 'a', easy())
    expect(state.results).toHaveLength(4)
  })

  it('marks the previous fighter as benched when switching', () => {
    const state = createDungeon([
      card({ cardId: 'a', atk: 1000 }),
      card({ cardId: 'b', atk: 1000 }),
    ])
    const easy = () => enemy({ atk: 1, maxHp: 1000, hp: 1000 })

    playDungeonRound(state, 'a', easy())
    playDungeonRound(state, 'b', easy())

    expect(state.rotation.a).toEqual({ lastFoughtRound: 1, benchedAtRound: 1 })
    expect(state.rotation.b).toEqual({ lastFoughtRound: 2, benchedAtRound: null })
    expect(canDeployCard(state, 'a')).toBe(true)
  })
})

describe('dungeon boss rule', () => {
  function bossRun(): DungeonState {
    return createDungeon([
      card({ cardId: 'a', atk: 1000, maxHp: 1000 }),
      card({ cardId: 'boss', faction: 'horde', atk: 1000, maxHp: 1000, isBoss: true }),
    ])
  }

  const enemyWithRevive = () =>
    enemy({ faction: 'darkness', atk: 1, maxHp: 1000, hp: 1000 })

  it('blocks the boss card before the boss round', () => {
    const state = bossRun()
    for (let round = 0; round < 4; round++) {
      playDungeonRound(state, 'a', enemyWithRevive())
    }

    expect(state.round).toBe(5)
    expect(canDeployCard(state, 'boss')).toBe(false)
    expect(() => playDungeonRound(state, 'boss', enemyWithRevive())).toThrow(DeploymentError)
  })

  it('keeps boss banner traits active while the boss does not fight', () => {
    const state = bossRun()
    playDungeonRound(state, 'a', enemyWithRevive())
    expect(state.results[0].combat.traits.player).toEqual(['horde'])
  })

  it('allows the boss card in round 10 and finishes the dungeon after it', () => {
    const state = bossRun()
    for (let round = 0; round < 9; round++) {
      playDungeonRound(state, 'a', enemyWithRevive())
    }

    expect(state.round).toBe(10)
    expect(canDeployCard(state, 'boss')).toBe(true)

    const result = playDungeonRound(state, 'boss', enemyWithRevive())
    expect(result.cardId).toBe('boss')
    expect(result.winner).toBe('player')
    expect(state.activeCardId).toBe('boss')
    expect(state.finished).toBe(true)
    expect(state.rotation.boss.lastFoughtRound).toBe(10)
    expect(() => playDungeonRound(state, 'boss', enemyWithRevive())).toThrow(/finished/)
  })
})
