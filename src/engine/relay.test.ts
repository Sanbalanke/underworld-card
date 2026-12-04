import { describe, expect, it } from 'vitest'
import {
  createTournament,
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
    isBoss: false,
    ...overrides,
  }
}

describe('relay 2v2', () => {
  it('brings the second fighter in at full hp when the first dies', () => {
    const result = runRelay(
      [card({ cardId: 'a1' }), card({ cardId: 'a2' })],
      [card({ cardId: 'b1', atk: 1000, maxHp: 1000, hp: 1000 })],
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
      [card({ cardId: 'a1', atk: 1000 }), card({ cardId: 'a2' })],
      [card({ cardId: 'b1', atk: 1, hp: 100 })],
    )

    expect(result.winner).toBe('player')
    expect(result.duels).toHaveLength(1)
    expect(result.stats.a2.fights).toBe(0)
    expect(result.stats.a1).toMatchObject({ fights: 1, died: false })
  })

  it('keeps a fighter that lands the lethal strike without taking the reply', () => {
    const result = runRelay(
      [card({ cardId: 'a1', atk: 1000, maxHp: 10 }), card({ cardId: 'a2', atk: 1000 })],
      [
        card({ cardId: 'b1', atk: 1000, maxHp: 10, hp: 10 }),
        card({ cardId: 'b2', atk: 1, hp: 100 }),
      ],
    )

    expect(result.winner).toBe('player')
    expect(result.duels).toHaveLength(2)
    expect(result.duels[0].winner).toBe('player')
    expect(result.duels.map((duel) => duel.playerEntryHp)).toEqual([10, 10])
    expect(result.stats.a1).toMatchObject({ fights: 2, died: false })
    expect(result.stats.a2.fights).toBe(0)
  })

  it('keeps the winner on the field with the remaining hp', () => {
    const result = runRelay(
      [card({ cardId: 'a1', atk: 1000 })],
      [
        card({ cardId: 'b1', atk: 30, maxHp: 1500, hp: 1500 }),
        card({ cardId: 'b2', atk: 1, hp: 100 }),
      ],
    )

    expect(result.winner).toBe('player')
    expect(result.duels).toHaveLength(2)
    expect(result.duels[0].playerEntryHp).toBe(100)
    expect(result.duels[1].playerEntryHp).toBe(70)
    expect(result.duels[1].enemyEntryHp).toBe(100)
    expect(result.stats.a1).toMatchObject({ fights: 2, damageTaken: 30, died: false })
  })
})

describe('relay 3v3', () => {
  it('sends all three fighters in order when they keep losing', () => {
    const result = runRelay(
      [card({ cardId: 'a1' }), card({ cardId: 'a2' }), card({ cardId: 'a3' })],
      [card({ cardId: 'b1', atk: 1000, maxHp: 1000, hp: 1000 })],
    )

    expect(result.winner).toBe('enemy')
    expect(result.duels).toHaveLength(3)
    expect(result.duels.map((duel) => duel.playerCardId)).toEqual(['a1', 'a2', 'a3'])
    expect(result.duels.map((duel) => duel.playerEntryHp)).toEqual([100, 100, 100])
    expect(result.stats.a3.died).toBe(true)
  })

  it('keeps a winning fighter on the field through all three enemies', () => {
    const result = runRelay(
      [card({ cardId: 'a1', atk: 1000 })],
      [card({ cardId: 'b1' }), card({ cardId: 'b2' }), card({ cardId: 'b3' })],
    )

    expect(result.winner).toBe('player')
    expect(result.duels).toHaveLength(3)
    expect(result.duels.map((duel) => duel.enemyCardId)).toEqual(['b1', 'b2', 'b3'])
    expect(result.duels.map((duel) => duel.playerEntryHp)).toEqual([100, 100, 100])
  })
})

describe('relay rules', () => {
  it('turns all traits off in tournament relays', () => {
    const result = runRelay(
      [card({ cardId: 'a1', faction: 'demon', atk: 1000 })],
      [card({ cardId: 'b1', faction: 'darkness' })],
    )

    expect(result.duels[0].combat.traits.player).toEqual([])
    expect(result.duels[0].combat.traits.enemy).toEqual([])
  })

  it('rejects an empty side', () => {
    expect(() => runRelay([], [card()])).toThrow()
    expect(() => runRelay([card()], [])).toThrow()
  })
})

describe('relay artifacts', () => {
  it('applies vitality and sharpening once at relay start', () => {
    const result = runRelay(
      [card({ cardId: 'a1', atk: 1000 })],
      [card({ cardId: 'b1', atk: 1, hp: 100 })],
      { playerArtifacts: ['vitality', 'sharpening'] },
    )

    expect(result.duels[0].combat.player.maxHp).toBe(115)
    expect(result.duels[0].combat.player.atk).toBe(1002)
  })

  it('keeps the vitality bonus across duels', () => {
    const result = runRelay(
      [card({ cardId: 'a1', atk: 1000 })],
      [
        card({ cardId: 'b1', atk: 10, maxHp: 1500, hp: 1500 }),
        card({ cardId: 'b2', atk: 10, hp: 100 }),
      ],
      { playerArtifacts: ['vitality'] },
    )

    expect(result.duels[0].combat.player.maxHp).toBe(115)
    expect(result.duels[1].playerEntryHp).toBe(105)
  })

  it('applies thorns inside relay duels', () => {
    const result = runRelay(
      [card({ cardId: 'a1', atk: 50 })],
      [card({ cardId: 'b1', atk: 10, hp: 100 })],
      { playerArtifacts: ['thorns'] },
    )

    expect(result.duels[0].combat.player.hp).toBe(90)
    expect(result.duels[0].combat.events).toContainEqual({
      type: 'thorns',
      src: 'player',
      dst: 'enemy',
      dmg: 1,
      eff: 1,
    })
  })

  it('does not apply player artifacts to the enemy side', () => {
    const result = runRelay(
      [card({ cardId: 'a1', atk: 10 })],
      [card({ cardId: 'b1', atk: 10, hp: 100 })],
      { playerArtifacts: ['sharpening'] },
    )

    expect(result.duels[0].combat.player.atk).toBe(12)
    expect(result.duels[0].combat.enemy.atk).toBe(10)
  })

  it('passes artifacts through tournament rounds', () => {
    const tournament = createTournament()
    playTournamentRound(
      tournament,
      [card({ cardId: 'p1', atk: 1000 })],
      [card({ cardId: 'e1', atk: 1, hp: 10 })],
      { playerArtifacts: ['vitality'] },
    )

    expect(tournament.results[0].relay.duels[0].combat.player.maxHp).toBe(115)
  })
})

describe('tournament rounds', () => {
  const strong = (id: string) => card({ cardId: id, atk: 1000, maxHp: 100 })
  const weak = (id: string) => card({ cardId: id, atk: 1, maxHp: 10, hp: 10 })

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
      [card({ cardId: 'p1', atk: 1, maxHp: 10, hp: 10 })],
      [card({ cardId: 'e1', atk: 1000, maxHp: 1000, hp: 1000 })],
    )

    expect(tournament.finished).toBe(true)
    expect(tournament.wonAll).toBe(false)
    expect(tournament.roundIndex).toBe(0)
  })
})
