import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import type { Combatant, Side } from './combat.ts'
import {
  availableCardIds,
  canDeployCard,
  playDungeonRound,
  type DungeonRoundResult,
} from './dungeon.ts'
import {
  canEvacuate,
  enemyAt,
  enemyCombatant,
  finishRun,
  goldEarned,
  loadDungeonDefinitions,
  parseDungeonDefinitions,
  playMetaDungeonRound,
  resolveRun,
  roundGold,
  roundGoldBonus,
  runDungeon,
  runOutcome,
  startRun,
  stonesEarned,
} from './dungeonMeta.ts'
import {
  MetaStore,
  createNewGame,
  type MetaRun,
  type MetaState,
  type StorageLike,
} from './meta.ts'
import { bannerFactions, squadRunCards } from './squad.ts'
import type { RunCard, RunCardStats } from './runStats.ts'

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

function runCard(overrides: Partial<RunCard> = {}): RunCard {
  return {
    cardId: 'light-strazh#0',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    isBoss: false,
    ...overrides,
  }
}

function stats(cardId: string, died: boolean, hits = 0): RunCardStats {
  return {
    cardId,
    fights: 1,
    damageDealt: 0,
    effectiveDamage: 0,
    damageTaken: 0,
    hits,
    died,
  }
}

function fakeResult(round: number, winner: Side): DungeonRoundResult {
  return {
    round,
    cardId: 'light-strazh#0',
    enemyCardId: 'dummy',
    winner,
    hpBefore: 1,
    hpAfter: 1,
    healed: 0,
    stats: stats('light-strazh#0', false),
    combat: {} as DungeonRoundResult['combat'],
  }
}

const definitions = loadDungeonDefinitions()
const firstDungeon = definitions[0]

function preparedRun(
  state: MetaState,
  rounds: number[],
  bossWin: boolean,
  heroDied: boolean,
  victimDied: boolean,
): MetaRun {
  const run = startRun(
    [runCard(), runCard({ cardId: 'darkness-mechnik#1', faction: 'darkness' })],
    firstDungeon.id,
  )

  run.dungeon.results = rounds.map((round) =>
    fakeResult(
      round,
      round === balance.dungeon.bossRound && !bossWin ? 'enemy' : 'player',
    ),
  )
  run.dungeon.stats = {
    'light-strazh#0': stats('light-strazh#0', heroDied),
    'darkness-mechnik#1': stats('darkness-mechnik#1', victimDied),
  }
  run.dungeon.finished = rounds.includes(balance.dungeon.bossRound)

  state.run = run
  return run
}

describe('dungeon definitions', () => {
  it('loads three dungeons with nine rounds and a unique boss each', () => {
    expect(definitions).toHaveLength(3)
    expect(new Set(definitions.map((dungeon) => dungeon.id)).size).toBe(
      definitions.length,
    )
    expect(new Set(definitions.map((dungeon) => dungeon.boss.cardId)).size).toBe(
      definitions.length,
    )

    const cards = loadCards()

    for (const dungeon of definitions) {
      expect(dungeon.rounds).toHaveLength(balance.dungeon.rounds)
      expect(dungeon.name.length).toBeGreaterThan(0)

      for (const enemy of dungeon.rounds) {
        const card = cards.find((entry) => entry.id === enemy.cardId)
        expect(card, enemy.cardId).toBeDefined()
        expect(card!.isBoss).toBe(false)
        expect(enemy.level).toBeGreaterThanOrEqual(1)
        expect(enemy.level).toBeLessThanOrEqual(card!.levels.length)
      }

      const boss = cards.find((entry) => entry.id === dungeon.boss.cardId)
      expect(boss?.isBoss).toBe(true)
    }

    expect(
      definitions.map((dungeon) => {
        return cards.find((entry) => entry.id === dungeon.boss.cardId)?.faction
      }),
    ).toEqual(['light', 'demon', 'horde'])
  })

  it('grows difficulty from the first dungeon to the third', () => {
    const maxLevels = definitions.map((dungeon) =>
      Math.max(...dungeon.rounds.map((round) => round.level)),
    )

    expect(maxLevels).toEqual([1, 2, 3])
  })

  it('exposes the round lineup and the boss at round 10', () => {
    expect(enemyAt(firstDungeon, 1)).toEqual(firstDungeon.rounds[0])
    expect(enemyAt(firstDungeon, balance.dungeon.bossRound)).toEqual(
      firstDungeon.boss,
    )
    expect(enemyAt(firstDungeon, balance.dungeon.bossRound + 1)).toBeNull()
  })
})

describe('dungeon run start', () => {
  it('creates a run with banner traits and the dungeon seed', () => {
    const state = createNewGame()
    const runCards = squadRunCards(state.squad, state.owned)
    const run = startRun(runCards, firstDungeon.id, {
      playerTraits: bannerFactions(state.squad),
    })

    expect(run.dungeonId).toBe(firstDungeon.id)
    expect(run.seed).toBe(firstDungeon.seed)
    expect(run.round).toBe(1)
    expect(run.dungeon.round).toBe(1)
    expect(run.dungeon.cards).toHaveLength(
      state.squad.filter((cardId) => cardId !== null).length,
    )
    expect(run.dungeon.playerTraits).toEqual(bannerFactions(state.squad))
    expect(run.dungeon.bossFaction).toBe('light')
  })

  it('builds enemies from the configured card and level', () => {
    const config = firstDungeon.rounds[0]
    const combatant = enemyCombatant(config)
    const card = loadCards().find((entry) => entry.id === config.cardId)!

    expect(combatant.faction).toBe(card.faction)
    expect(combatant.cls).toBe(card.cls)
    expect(combatant.atk).toBe(card.levels[config.level - 1].atk)
    expect(combatant.maxHp).toBe(card.levels[config.level - 1].hp)
  })
})

describe('dungeon rewards and outcomes', () => {
  it('clears the boss: every squad card gains 10, stones include the boss bonus', () => {
    const state = createNewGame()
    const hero = state.owned.find((card) => card.cardId === 'light-strazh')!
    const victim = state.owned.find((card) => card.cardId === 'darkness-mechnik')!
    hero.xp = 50
    victim.xp = 50

    const rounds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    const run = preparedRun(state, rounds, true, false, true)
    const gold = goldEarned(run)
    const resolution = resolveRun(state, run, 'cleared')

    expect(resolution.outcome).toBe('cleared')
    expect(resolution.gold).toBe(gold)
    expect(resolution.stones).toBe(
      balance.economy.dungeonStoneRounds.length *
        balance.economy.stonePerMilestone +
        balance.economy.bossStoneBonus,
    )
    expect(hero.xp).toBe(50 + balance.xp.bossClearBonus)
    expect(victim.xp).toBe(50 + balance.xp.bossClearBonus)
    expect(state.gold).toBe(balance.economy.startGold + gold)
    expect(state.stones).toBe(resolution.stones)
    expect(state.run).toBeNull()
  })

  it('clears the boss after losing round 9: keeps the round-5 stone and the boss stone', () => {
    const state = createNewGame()
    const rounds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    const run = preparedRun(state, rounds, true, false, false)
    run.dungeon.results[8].winner = 'enemy'

    const resolution = resolveRun(state, run, 'cleared')
    const expected = balance.economy.stonePerMilestone + balance.economy.bossStoneBonus

    expect(resolution.stones).toBe(expected)
    expect(state.stones).toBe(expected)
  })

  it('evacuates after round 9: keeps gold and both milestone stones, every card gains 5', () => {
    const state = createNewGame()
    const hero = state.owned.find((card) => card.cardId === 'light-strazh')!
    const victim = state.owned.find((card) => card.cardId === 'darkness-mechnik')!
    hero.xp = 50
    victim.xp = 50

    const rounds = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    const run = preparedRun(state, rounds, false, false, true)
    const gold = goldEarned(run)
    const resolution = resolveRun(state, run, 'evacuated')
    const expectedStones =
      balance.economy.dungeonStoneRounds.length * balance.economy.stonePerMilestone

    expect(resolution.outcome).toBe('evacuated')
    expect(resolution.gold).toBe(gold)
    expect(resolution.gold).toBeGreaterThan(0)
    expect(resolution.stones).toBe(expectedStones)
    expect(hero.xp).toBe(50 + balance.xp.evacuateBonus)
    expect(victim.xp).toBe(50 + balance.xp.evacuateBonus)
    expect(state.gold).toBe(balance.economy.startGold + gold)
    expect(state.stones).toBe(expectedStones)
  })

  it('fails the run: no gold, no stones, and no outcome bonus', () => {
    const state = createNewGame()
    state.stones = 5
    const hero = state.owned.find((card) => card.cardId === 'light-strazh')!
    const victim = state.owned.find((card) => card.cardId === 'darkness-mechnik')!
    hero.xp = 50
    victim.xp = 50

    const run = preparedRun(state, [1], false, true, true)
    const resolution = resolveRun(state, run, 'failed')

    expect(resolution.outcome).toBe('failed')
    expect(resolution.gold).toBe(0)
    expect(resolution.stones).toBe(0)
    expect(hero.xp).toBe(50)
    expect(victim.xp).toBe(50)
    expect(state.gold).toBe(balance.economy.startGold)
    expect(state.stones).toBe(5)
  })

  it('keeps every squad card at its xp on failure, even those that did not fight', () => {
    const state = createNewGame()
    for (const card of state.owned) card.xp = 50
    const before = new Map(state.owned.map((card) => [card.cardId, card.xp]))
    const run = startRun(squadRunCards(state.squad, state.owned), firstDungeon.id)
    state.run = run
    run.dungeon.eliminated = run.dungeon.cards.map((card) => card.cardId)
    run.dungeon.finished = true

    const resolution = resolveRun(state, run, 'failed')

    expect(resolution.xp).toHaveLength(run.dungeon.cards.length)
    for (const delta of resolution.xp) {
      expect(delta.delta).toBe(0)
      expect(delta.hitXp).toBe(0)
      expect(delta.outcomeBonus).toBe(0)
      expect(delta.xpAfter).toBe(before.get(delta.cardId) ?? 0)
    }
  })

  it('detects the boss clear, the all-eliminated failure and the evacuation window', () => {
    const state = createNewGame()
    const cleared = preparedRun(
      state,
      [1, balance.dungeon.bossRound],
      true,
      false,
      false,
    )
    expect(runOutcome(cleared)).toBe('cleared')

    const failed = preparedRun(state, [1], false, true, true)
    failed.dungeon.eliminated = failed.dungeon.cards.map((card) => card.cardId)
    failed.dungeon.finished = true
    expect(runOutcome(failed)).toBe('failed')

    const evacuated = preparedRun(state, [1, 2, 3, 4, 5, 6, 7, 8, 9], false, false, false)
    expect(runOutcome(evacuated)).toBeNull()
    expect(canEvacuate(evacuated)).toBe(true)
  })

  it('keeps round gold deterministic and inside the configured range', () => {
    const [min, max] = balance.economy.dungeonGoldPerRound

    for (let round = 1; round <= balance.dungeon.bossRound; round += 1) {
      const gold = roundGold(firstDungeon.seed, round)
      expect(gold).toBe(roundGold(firstDungeon.seed, round))
      expect(gold).toBeGreaterThanOrEqual(min)
      expect(gold).toBeLessThanOrEqual(max)
      expect(roundGoldBonus(round)).toBe(
        round === balance.dungeon.bossRound
          ? balance.economy.bossGoldBonus
          : 0,
      )
    }
  })

  it('pays only for rounds the squad actually won', () => {
    const state = createNewGame()
    const run = preparedRun(state, [1, 2, 3], false, false, false)
    run.dungeon.results[1].winner = 'enemy'

    expect(goldEarned(run)).toBe(
      roundGold(run.dungeon.seed, 1) + roundGold(run.dungeon.seed, 3),
    )
  })

  it('counts milestone stones only after winning each milestone round', () => {
    const state = createNewGame()
    const partial = preparedRun(state, [1, 2], false, false, false)
    expect(stonesEarned(partial, 'evacuated')).toBe(0)

    const fourth = preparedRun(state, [1, 2, 3, 4], false, false, false)
    expect(stonesEarned(fourth, 'evacuated')).toBe(0)

    const fifth = preparedRun(state, [1, 2, 3, 4, 5], false, false, false)
    expect(stonesEarned(fifth, 'evacuated')).toBe(balance.economy.stonePerMilestone)

    const eighth = preparedRun(state, [1, 2, 3, 4, 5, 6, 7, 8], false, false, false)
    expect(stonesEarned(eighth, 'evacuated')).toBe(balance.economy.stonePerMilestone)

    const ninth = preparedRun(state, [1, 2, 3, 4, 5, 6, 7, 8, 9], false, false, false)
    expect(stonesEarned(ninth, 'evacuated')).toBe(
      balance.economy.stonePerMilestone * balance.economy.dungeonStoneRounds.length,
    )
    expect(stonesEarned(ninth, 'failed')).toBe(0)

    ninth.dungeon.results[8].winner = 'enemy'
    expect(stonesEarned(ninth, 'evacuated')).toBe(balance.economy.stonePerMilestone)

    ninth.dungeon.results[4].winner = 'enemy'
    expect(stonesEarned(ninth, 'evacuated')).toBe(0)
  })
})

describe('dungeon meta persistence', () => {
  it('resumes the same round and card HP after a reload', () => {
    const storage = fakeStorage()
    const game = createNewGame()
    const store = new MetaStore(game, storage)
    const run = startRun(squadRunCards(game.squad, game.owned), firstDungeon.id, {
      playerTraits: bannerFactions(game.squad),
    })

    store.decide((state) => {
      state.run = run
    })

    const firstCard = availableCardIds(run.dungeon)[0]
    const dummy: Combatant = {
      cardId: 'dummy',
      faction: 'horde',
      cls: 'warrior',
      atk: 1,
      maxHp: 5,
      hp: 5,
    }

    playMetaDungeonRound(store, run, firstCard, dummy)
    const hpAfter = run.dungeon.cards.find((card) => card.cardId === firstCard)!.hp
    expect(run.dungeon.round).toBe(2)

    const loaded = MetaStore.load(storage)
    expect(loaded.warning).toBeNull()
    expect(loaded.state.run?.round).toBe(2)
    expect(loaded.state.run?.dungeon.round).toBe(2)
    expect(loaded.state.run?.dungeonId).toBe(firstDungeon.id)
    expect(
      loaded.state.run?.dungeon.cards.find((card) => card.cardId === firstCard)?.hp,
    ).toBe(hpAfter)

    const resumed = loaded.state.run!.dungeon
    const nextCard = availableCardIds(resumed)[0]
    expect(playDungeonRound(resumed, nextCard, dummy).round).toBe(2)
  })

  it('autosaves a resolved run and clears the active snapshot', () => {
    const storage = fakeStorage()
    const game = createNewGame()
    const store = new MetaStore(game, storage)
    const run = startRun(squadRunCards(game.squad, game.owned), firstDungeon.id)

    store.decide((state) => {
      state.run = run
    })
    const resolution = finishRun(store, run, 'failed')

    expect(resolution.outcome).toBe('failed')
    expect(store.state.run).toBeNull()

    const loaded = MetaStore.load(storage)
    expect(loaded.warning).toBeNull()
    expect(loaded.state.run).toBeNull()
    expect(loaded.state.gold).toBe(balance.economy.startGold)
  })

  it('keeps the player boss locked until round 10', () => {
    const game = createNewGame()
    const bossId = 'darkness-vladyka'
    game.owned.push({ cardId: bossId, level: 1, xp: 0 })
    game.squad[game.squad.length - 1] = bossId
    const run = startRun(squadRunCards(game.squad, game.owned), firstDungeon.id)
    const boss = run.dungeon.cards.find((card) => card.isBoss)!

    expect(canDeployCard(run.dungeon, boss.cardId)).toBe(false)
    expect(availableCardIds(run.dungeon)).not.toContain(boss.cardId)

    run.dungeon.round = balance.dungeon.bossCardDeployRound

    expect(canDeployCard(run.dungeon, boss.cardId)).toBe(true)
    expect(availableCardIds(run.dungeon)).toContain(boss.cardId)
  })

  it('falls back to the first dungeon for a run saved without an id', () => {
    const game = createNewGame()
    const run = startRun(squadRunCards(game.squad, game.owned), firstDungeon.id)
    delete run.dungeonId

    expect(runDungeon(run)).toEqual(firstDungeon)
  })
})

describe('dungeon definitions validation', () => {
  it('rejects a lineup that reuses the boss slot', () => {
    const raw = {
      dungeons: [
        {
          id: 'bad',
          name: 'Bad',
          seed: 1,
          rounds: Array.from({ length: balance.dungeon.rounds }, () => ({
            cardId: 'light-strazh',
            level: 1,
          })),
          boss: { cardId: 'light-strazh', level: 1 },
        },
      ],
    }

    expect(() => parseDungeonDefinitions(raw)).toThrow(/boss card/i)
  })

  it('rejects two dungeons that share a boss', () => {
    const raw = {
      dungeons: [
        {
          id: 'one',
          name: 'One',
          seed: 1,
          rounds: firstDungeon.rounds,
          boss: firstDungeon.boss,
        },
        {
          id: 'two',
          name: 'Two',
          seed: 2,
          rounds: firstDungeon.rounds,
          boss: firstDungeon.boss,
        },
      ],
    }

    expect(() => parseDungeonDefinitions(raw)).toThrow(/reused/i)
  })
})
