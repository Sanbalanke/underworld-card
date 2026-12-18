import { describe, expect, it } from 'vitest'
import type { Combatant } from '../engine/combat.ts'
import { autoPlayDiceDuel } from '../engine/diceCombat.ts'
import { createDungeon } from '../engine/dungeon.ts'
import {
  commitGraphDuel,
  prepareGraphDuel,
  type GraphNode,
  type GraphRunState,
} from '../engine/graphMeta.ts'
import type { RunCard } from '../engine/runStats.ts'

function card(overrides: Partial<RunCard> = {}): RunCard {
  return {
    cardId: 'a',
    faction: 'light',
    cls: 'warrior',
    atk: 20,
    maxHp: 600,
    hp: 600,
    dmg: [20, 20],
    speed: 6,
    isBoss: false,
    ...overrides,
  }
}

function enemy(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'enemy',
    faction: 'darkness',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    dmg: [1, 1],
    speed: 2,
    ...overrides,
  }
}

function duelRun(
  cardOverrides: Partial<RunCard> = {},
  enemyOverrides: Partial<Combatant> = {},
): { run: GraphRunState; node: GraphNode } {
  const dungeon = createDungeon([card(cardOverrides)], {
    seed: 7,
    playerTraits: [],
    bossFaction: null,
  })
  const node: GraphNode = {
    id: 'n1-0',
    column: 1,
    type: 'enemy',
    enemy: enemy(enemyOverrides),
  }
  const run: GraphRunState = {
    seed: 7,
    round: 1,
    dungeon,
    graph: {
      seed: 7,
      nodes: [
        { id: 'n0-0', column: 0, type: 'entrance' },
        node,
      ],
      edges: [{ from: 'n0-0', to: 'n1-0' }],
    },
    currentNode: 'n0-0',
    visited: [],
    failedNodes: [],
    ledger: { gold: 0, stones: 0 },
    dungeonId: 'ashen-crypt',
  }
  return { run, node }
}

describe('animated dice dungeon duel', () => {
  it('does not mutate the run before the duel is committed', () => {
    const { run, node } = duelRun()

    const prepared = prepareGraphDuel(run, node, 'a')

    expect(run.round).toBe(1)
    expect(run.dungeon.results).toHaveLength(0)
    expect(run.dungeon.cards[0].hp).toBe(600)
    expect(run.pendingDuel).toBeUndefined()
    expect(prepared.hpBefore).toBe(600)
    expect(prepared.dice.round).toBe(1)
    expect(prepared.dice.phase).toBe('planning')
  })

  it('commits exactly the deterministic auto-play result and stores losses', () => {
    const { run, node } = duelRun()
    const prepared = prepareGraphDuel(run, node, 'a')
    run.pendingDuel = prepared

    const auto = autoPlayDiceDuel(prepared.dice)
    const replay = duelRun()
    const replayPrepared = prepareGraphDuel(replay.run, replay.node, 'a')
    const replayAuto = autoPlayDiceDuel(replayPrepared.dice)

    expect(replayAuto.winner).toBe(auto.winner)
    expect(replayAuto.round).toBe(auto.round)
    expect(replayAuto.player.hp).toBe(auto.player.hp)
    expect(replayAuto.enemy.hp).toBe(auto.enemy.hp)

    const result = commitGraphDuel(run, prepared)

    expect(run.pendingDuel).toBeUndefined()
    expect(result.winner).toBe(auto.winner)
    expect(result.winner).toBe('player')
    expect(run.dungeon.results).toHaveLength(1)
    expect(run.dungeon.cards[0].hp).toBe(result.result.hpAfter)
    expect(run.dungeon.activeCardId).toBe('a')
    expect(run.dungeon.eliminated).toEqual([])
    expect(run.dungeon.rotation.a.lastFoughtRound).toBe(1)
    expect(run.dungeon.rotation.a.benchedAtRound).toBeNull()
    expect(run.dungeon.stats.a.fights).toBe(1)
    expect(run.dungeon.stats.a.hits).toBeGreaterThan(0)
    expect(run.dungeon.stats.a.damageDealt).toBeGreaterThan(0)
    expect(result.result.combat.tick).toBe(auto.round)
    const damagingHits = auto.events.filter(
      (event) =>
        (event.type === 'hit' || event.type === 'riposte') &&
        event.src === 'player' &&
        event.eff > 0,
    ).length
    expect(run.dungeon.stats.a.hits).toBe(damagingHits)
    expect(result.gold).toBeGreaterThan(0)
  })

  it('eliminates the card when the enemy wins the duel', () => {
    const { run, node } = duelRun(
      { maxHp: 10, hp: 10, atk: 1, dmg: [1, 1], speed: 2 },
      { atk: 100, maxHp: 500, hp: 500, dmg: [100, 100], speed: 8 },
    )
    const prepared = prepareGraphDuel(run, node, 'a')
    const auto = autoPlayDiceDuel(prepared.dice)
    expect(auto.winner).toBe('enemy')

    const result = commitGraphDuel(run, prepared)

    expect(result.winner).toBe('enemy')
    expect(run.dungeon.cards[0].hp).toBe(0)
    expect(run.dungeon.activeCardId).toBeNull()
    expect(run.dungeon.eliminated).toContain('a')
    expect(run.dungeon.stats.a.died).toBe(true)
    expect(result.result.hpAfter).toBe(0)
    expect(result.gold).toBe(0)
  })
})
