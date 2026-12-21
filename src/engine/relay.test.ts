import { describe, expect, it } from 'vitest'
import { resolveRound } from './diceCombat.ts'
import {
  beginRelayDuel,
  createRelayState,
  createTournament,
  finishRelayDuel,
  playTournamentRound,
  runRelay,
} from './relay.ts'
import type { RunCard } from './runStats.ts'

function card(overrides: Partial<RunCard> = {}): RunCard {
  return {
    cardId: 'card',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    dmg: [5, 5],
    speed: 3,
    level: 1,
    isBoss: false,
    ...overrides,
  }
}

/** Marks the active dice duel as won by the player with the given remaining HP. */
function winCurrentDuel(
  relay: ReturnType<typeof createRelayState>,
  players: RunCard[],
  enemies: RunCard[],
  hp: number,
  damageTaken = 0,
): void {
  const current = relay.current
  if (!current) throw new Error('relay has no active duel')
  const dice = current.dice
  dice.player.hp = hp
  dice.enemy.hp = 0
  dice.dead.enemy = true
  dice.winner = 'player'
  dice.phase = 'finished'
  dice.stats.player.taken = damageTaken
  finishRelayDuel(relay, players, enemies)
}

describe('relay 2v2', () => {
  it('brings the second fighter in at full hp when the first dies', () => {
    const result = runRelay(
      [
        card({ cardId: 'a1', dmg: [1, 1], speed: 1 }),
        card({ cardId: 'a2', dmg: [1, 1], speed: 1 }),
      ],
      [
        card({
          cardId: 'b1',
          atk: 1000,
          maxHp: 100000,
          hp: 100000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
    )

    expect(result.winner).toBe('enemy')
    expect(result.duels).toHaveLength(2)
    expect(result.duels.map((duel) => duel.playerEntryHp)).toEqual([100, 100])
    expect(result.stats.a1).toMatchObject({ fights: 1, died: true })
    expect(result.stats.a2).toMatchObject({ fights: 1, died: true })
    expect(result.stats.b1).toMatchObject({ fights: 2, died: false })
  })

  it('does not bring the second fighter in when the first survives', () => {
    const result = runRelay(
      [
        card({
          cardId: 'a1',
          atk: 1000,
          maxHp: 1000,
          hp: 1000,
          dmg: [5000, 5000],
          speed: 10,
        }),
        card({ cardId: 'a2' }),
      ],
      [card({ cardId: 'b1', atk: 1, maxHp: 100, hp: 100, dmg: [1, 1], speed: 1 })],
    )

    expect(result.winner).toBe('player')
    expect(result.duels).toHaveLength(1)
    expect(result.stats.a2.fights).toBe(0)
    expect(result.stats.a1).toMatchObject({ fights: 1, died: false })
  })

  it('keeps a fighter that lands the lethal strike without taking the reply', () => {
    const players = [
      card({ cardId: 'a1', maxHp: 10, hp: 10, dmg: [5000, 5000], speed: 10 }),
      card({ cardId: 'a2', dmg: [5000, 5000], speed: 10 }),
    ]
    const enemies = [
      card({ cardId: 'b1', maxHp: 10, hp: 10, dmg: [5000, 5000], speed: 1 }),
      card({ cardId: 'b2', maxHp: 100, hp: 100, dmg: [1, 1], speed: 1 }),
    ]
    const relay = createRelayState()
    beginRelayDuel(relay, players, enemies)
    winCurrentDuel(relay, players, enemies, 10)
    winCurrentDuel(relay, players, enemies, 10)

    expect(relay.winner).toBe('player')
    expect(relay.duels).toHaveLength(2)
    expect(relay.duels[0].winner).toBe('player')
    expect(relay.duels.map((duel) => duel.playerEntryHp)).toEqual([10, 10])
    expect(relay.stats.a1).toMatchObject({ fights: 2, died: false })
    expect(relay.stats.a2?.fights ?? 0).toBe(0)
  })

  it('keeps the winner on the field with the remaining hp', () => {
    const players = [card({ cardId: 'a1' })]
    const enemies = [
      card({ cardId: 'b1', atk: 30, maxHp: 1500, hp: 1500 }),
      card({ cardId: 'b2', atk: 1, hp: 100 }),
    ]
    const relay = createRelayState()
    beginRelayDuel(relay, players, enemies)
    winCurrentDuel(relay, players, enemies, 70, 30)

    expect(relay.current?.playerEntryHp).toBe(70)
    expect(relay.current?.enemyEntryHp).toBe(100)
    expect(relay.current?.dice.enemy.cardId).toBe('b2')

    winCurrentDuel(relay, players, enemies, 70, 0)
    expect(relay.winner).toBe('player')
    expect(relay.duels).toHaveLength(2)
    expect(relay.duels[0].playerEntryHp).toBe(100)
    expect(relay.duels[1].playerEntryHp).toBe(70)
    expect(relay.stats.a1).toMatchObject({ fights: 2, damageTaken: 30, died: false })
  })
})

describe('relay 3v3', () => {
  it('sends all three fighters in order when they keep losing', () => {
    const result = runRelay(
      [
        card({ cardId: 'a1', dmg: [1, 1], speed: 1 }),
        card({ cardId: 'a2', dmg: [1, 1], speed: 1 }),
        card({ cardId: 'a3', dmg: [1, 1], speed: 1 }),
      ],
      [
        card({
          cardId: 'b1',
          atk: 1000,
          maxHp: 100000,
          hp: 100000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
    )

    expect(result.winner).toBe('enemy')
    expect(result.duels).toHaveLength(3)
    expect(result.duels.map((duel) => duel.playerCardId)).toEqual(['a1', 'a2', 'a3'])
    expect(result.duels.map((duel) => duel.playerEntryHp)).toEqual([100, 100, 100])
    expect(result.stats.a3.died).toBe(true)
  })

  it('keeps a winning fighter on the field through all three enemies', () => {
    const players = [card({ cardId: 'a1', dmg: [5000, 5000], speed: 10 })]
    const enemies = [
      card({ cardId: 'b1', maxHp: 100, hp: 100, dmg: [1, 1], speed: 1 }),
      card({ cardId: 'b2', maxHp: 100, hp: 100, dmg: [1, 1], speed: 1 }),
      card({ cardId: 'b3', maxHp: 100, hp: 100, dmg: [1, 1], speed: 1 }),
    ]
    const relay = createRelayState()
    beginRelayDuel(relay, players, enemies)
    winCurrentDuel(relay, players, enemies, 100)
    winCurrentDuel(relay, players, enemies, 100)
    winCurrentDuel(relay, players, enemies, 100)

    expect(relay.winner).toBe('player')
    expect(relay.duels).toHaveLength(3)
    expect(relay.duels.map((duel) => duel.enemyCardId)).toEqual(['b1', 'b2', 'b3'])
    expect(relay.duels.map((duel) => duel.playerEntryHp)).toEqual([100, 100, 100])
  })
})

describe('relay rules', () => {
  it('turns all traits off in tournament relays', () => {
    const result = runRelay(
      [
        card({
          cardId: 'a1',
          faction: 'demon',
          atk: 1000,
          maxHp: 1000,
          hp: 1000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
      [card({ cardId: 'b1', faction: 'darkness', dmg: [1, 1], speed: 1 })],
    )

    expect(result.duels[0].dice.traits.player).toEqual([])
    expect(result.duels[0].dice.traits.enemy).toEqual([])
    expect(result.duels[0].dice.traitsDisabled).toBe(true)
  })

  it('rejects an empty side', () => {
    expect(() => runRelay([], [card()])).toThrow()
    expect(() => runRelay([card()], [])).toThrow()
  })
})

describe('relay artifacts', () => {
  it('applies vitality and sharpening once at relay start', () => {
    const result = runRelay(
      [
        card({
          cardId: 'a1',
          atk: 1000,
          maxHp: 1000,
          hp: 1000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
      [card({ cardId: 'b1', atk: 1, hp: 100, dmg: [1, 1], speed: 1 })],
      { playerArtifacts: ['vitality', 'sharpening'] },
    )

    expect(result.duels[0].dice.player.maxHp).toBe(1150)
    expect(result.duels[0].dice.player.atk).toBe(1002)
  })

  it('keeps the vitality bonus across duels', () => {
    const result = runRelay(
      [
        card({
          cardId: 'a1',
          atk: 1000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
      [
        card({ cardId: 'b1', atk: 10, maxHp: 1500, hp: 1500, dmg: [1, 1], speed: 1 }),
        card({ cardId: 'b2', atk: 10, hp: 100, dmg: [1, 1], speed: 1 }),
      ],
      { playerArtifacts: ['vitality'] },
    )

    expect(result.winner).toBe('player')
    expect(result.duels[0].dice.player.maxHp).toBe(115)
    expect(result.duels[1].dice.player.maxHp).toBe(115)
    expect(result.duels[1].playerEntryHp).toBe(result.duels[0].dice.player.hp)
  })

  it('applies thorns inside relay duels', () => {
    const players = [card({ cardId: 'a1', maxHp: 100, hp: 100, speed: 1 })]
    const enemies = [
      card({
        cardId: 'b1',
        maxHp: 100,
        hp: 100,
        dmg: [10, 10],
        speed: 10,
      }),
    ]
    const relay = createRelayState()
    const current = beginRelayDuel(relay, players, enemies, {
      seed: 1,
      playerArtifacts: ['thorns'],
    })
    const dice = current.dice
    dice.playerDice = [1, 1, 1]
    dice.enemyDice = [3, 2, 2]
    dice.playerPlacement = ['recovery', 'recovery', 'recovery']
    dice.enemyPlacement = ['fast', 'fast', 'fast']
    dice.intent = {
      attack: 'fast',
      defense: null,
      recovery: false,
      attackRange: [7, 7],
      defenseRange: null,
      recoveryRange: null,
      attackSum: 7,
      defenseSum: 0,
      recoverySum: 0,
      stunned: false,
    }
    expect(resolveRound(dice)).toBe(true)

    expect(dice.player.hp).toBeLessThan(100)
    const thorns = dice.events.find((event) => event.type === 'thorns')
    expect(thorns).toMatchObject({ src: 'player', dst: 'enemy' })
    if (thorns && thorns.type === 'thorns') {
      expect(thorns.dmg).toBeGreaterThan(0)
      expect(thorns.eff).toBeGreaterThan(0)
    }
  })

  it('does not apply player artifacts to the enemy side', () => {
    const result = runRelay(
      [
        card({
          cardId: 'a1',
          atk: 10,
          maxHp: 1000,
          hp: 1000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
      [card({ cardId: 'b1', atk: 10, hp: 100, dmg: [1, 1], speed: 1 })],
      { playerArtifacts: ['sharpening'] },
    )

    expect(result.duels[0].dice.player.atk).toBe(12)
    expect(result.duels[0].dice.enemy.atk).toBe(10)
  })

  it('passes artifacts through tournament rounds', () => {
    const tournament = createTournament()
    playTournamentRound(
      tournament,
      [
        card({
          cardId: 'p1',
          atk: 1000,
          maxHp: 1000,
          hp: 1000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
      [card({ cardId: 'e1', atk: 1, hp: 10, dmg: [1, 1], speed: 1 })],
      { playerArtifacts: ['vitality'] },
    )

    expect(tournament.results[0].relay.duels[0].dice.player.maxHp).toBe(1150)
  })
})

describe('tournament rounds', () => {
  const strong = (id: string) =>
    card({
      cardId: id,
      atk: 1000,
      maxHp: 500,
      hp: 500,
      dmg: [5000, 5000],
      speed: 10,
    })
  const weak = (id: string) =>
    card({ cardId: id, atk: 1, maxHp: 10, hp: 10, dmg: [1, 1], speed: 1 })

  it('runs 1v1, 2v2 and 3v3 rounds and wins the pot on a sweep', () => {
    const tournament = createTournament()

    playTournamentRound(tournament, [strong('p1')], [weak('e1')])
    playTournamentRound(
      tournament,
      [strong('p2'), strong('p3')],
      [weak('e2'), weak('e3')],
    )
    playTournamentRound(
      tournament,
      [strong('p4'), strong('p5'), strong('p6')],
      [weak('e4'), weak('e5'), weak('e6')],
    )

    expect(tournament.results.map((result) => result.size)).toEqual([1, 2, 3])
    expect(tournament.finished).toBe(true)
    expect(tournament.wonAll).toBe(true)
  })

  it('validates the roster size of the current round', () => {
    const tournament = createTournament()
    playTournamentRound(tournament, [strong('p1')], [weak('e1')])

    expect(() =>
      playTournamentRound(tournament, [strong('p2')], [weak('e2')]),
    ).toThrow(/2v2/)
  })

  it('ends the tournament on the first loss', () => {
    const tournament = createTournament()
    playTournamentRound(
      tournament,
      [card({ cardId: 'p1', atk: 1, maxHp: 10, hp: 10, dmg: [1, 1], speed: 1 })],
      [
        card({
          cardId: 'e1',
          atk: 1000,
          maxHp: 1000,
          hp: 1000,
          dmg: [5000, 5000],
          speed: 10,
        }),
      ],
    )

    expect(tournament.finished).toBe(true)
    expect(tournament.wonAll).toBe(false)
    expect(tournament.roundIndex).toBe(0)
  })
})
