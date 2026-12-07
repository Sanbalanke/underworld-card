import { describe, expect, it } from 'vitest'
import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import { createNewGame, type MetaState, type OwnedCard } from './meta.ts'
import {
  applyRunXp,
  artForLevel,
  checkLevelUp,
  levelUp,
  unlockBosses,
  xpProgress,
} from './progression.ts'
import type { RunCardStats } from './runStats.ts'
import { xpFromHits } from './xp.ts'

const [level2At, level3At] = balance.xp.thresholds

function owned(game: MetaState, cardId: string): OwnedCard {
  const card = game.owned.find((item) => item.cardId === cardId)
  if (!card) throw new Error(`missing starter card: ${cardId}`)
  return card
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

describe('levelUp', () => {
  it('blocks when stones are missing and does not spend them', () => {
    const game = createNewGame()
    const card = owned(game, 'light-strazh')
    card.xp = level2At
    game.stones = 0

    const result = levelUp(game, card.cardId)

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-enough-stones')
    expect(card.level).toBe(1)
    expect(game.stones).toBe(0)
  })

  it('blocks when xp is missing and does not spend stones', () => {
    const game = createNewGame()
    const card = owned(game, 'light-strazh')
    card.xp = level2At - 1
    game.stones = balance.economy.stoneCostLevel2

    const result = levelUp(game, card.cardId)

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-enough-xp')
    expect(card.level).toBe(1)
    expect(game.stones).toBe(balance.economy.stoneCostLevel2)
  })

  it('previews a level-up without mutating the state', () => {
    const game = createNewGame()
    const card = owned(game, 'light-strazh')
    card.xp = level2At
    game.stones = balance.economy.stoneCostLevel2

    const check = checkLevelUp(game, card.cardId)

    expect(check.ok).toBe(true)
    expect(check.cost).toBe(balance.economy.stoneCostLevel2)
    expect(check.requiredXp).toBe(level2At)
    expect(card.level).toBe(1)
    expect(game.stones).toBe(balance.economy.stoneCostLevel2)
  })

  it('spends level-2 stones, raises the level and keeps XP', () => {
    const game = createNewGame()
    const card = owned(game, 'light-strazh')
    card.xp = level2At + 5
    game.stones = balance.economy.stoneCostLevel2

    const result = levelUp(game, card.cardId)

    expect(result.ok).toBe(true)
    expect(card.level).toBe(2)
    expect(game.stones).toBe(0)
    expect(card.xp).toBe(level2At + 5)
  })

  it('charges the level-3 cost', () => {
    const game = createNewGame()
    const card = owned(game, 'light-strazh')
    card.level = 2
    card.xp = level3At
    game.stones = balance.economy.stoneCostLevel3

    const result = levelUp(game, card.cardId)

    expect(result.ok).toBe(true)
    expect(card.level).toBe(3)
    expect(game.stones).toBe(0)
  })

  it('blocks a card that is already at max level', () => {
    const game = createNewGame()
    const card = owned(game, 'light-strazh')
    card.level = 3
    card.xp = level3At
    game.stones = balance.economy.stoneCostLevel3

    const result = levelUp(game, card.cardId)

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('max-level')
    expect(card.level).toBe(3)
    expect(game.stones).toBe(balance.economy.stoneCostLevel3)
  })
})

describe('unlockBosses', () => {
  it('does not unlock with only one level-2 card', () => {
    const game = createNewGame()
    owned(game, 'darkness-mechnik').level = 2

    const added = unlockBosses(game)

    expect(added).toEqual([])
    expect(game.owned.some((card) => card.cardId === 'darkness-vladyka')).toBe(false)
  })

  it('unlocks the faction boss with two level-2 cards and is idempotent', () => {
    const game = createNewGame()
    owned(game, 'darkness-mechnik').level = 2
    owned(game, 'darkness-kultist').level = 2

    const added = unlockBosses(game)

    expect(added).toEqual(['darkness-vladyka'])
    expect(game.owned.filter((card) => card.cardId === 'darkness-vladyka')).toHaveLength(1)
    expect(game.unlockedBosses).toContain('darkness-vladyka')

    expect(unlockBosses(game)).toEqual([])
    expect(game.owned.filter((card) => card.cardId === 'darkness-vladyka')).toHaveLength(1)
  })

  it('unlocks the light boss with two level-2 cards', () => {
    const game = createNewGame()
    owned(game, 'light-strazh').level = 2
    owned(game, 'light-luchnik').level = 2

    const added = unlockBosses(game)

    expect(added).toEqual(['light-arkhangel'])
    expect(game.unlockedBosses).toContain('light-arkhangel')
    expect(game.owned.filter((card) => card.cardId === 'light-arkhangel')).toHaveLength(1)
  })
})

describe('applyRunXp', () => {
  it('gives the boss bonus to every squad card, including deaths', () => {
    const game = createNewGame()
    const survivor = owned(game, 'light-strazh')
    const dead = owned(game, 'darkness-mechnik')
    survivor.xp = 50
    dead.xp = 50

    const deltas = applyRunXp(
      game.owned,
      {
        [survivor.cardId]: stats(survivor.cardId, false),
        [dead.cardId]: stats(dead.cardId, true),
      },
      'cleared',
    )

    expect(survivor.xp).toBe(50 + balance.xp.bossClearBonus)
    expect(dead.xp).toBe(50 + balance.xp.bossClearBonus)
    expect(deltas).toEqual([
      {
        cardId: survivor.cardId,
        delta: balance.xp.bossClearBonus,
        hitXp: 0,
        outcomeBonus: balance.xp.bossClearBonus,
        xpBefore: 50,
        xpAfter: 50 + balance.xp.bossClearBonus,
      },
      {
        cardId: dead.cardId,
        delta: balance.xp.bossClearBonus,
        hitXp: 0,
        outcomeBonus: balance.xp.bossClearBonus,
        xpBefore: 50,
        xpAfter: 50 + balance.xp.bossClearBonus,
      },
    ])
  })

  it('gives the evacuation bonus to every squad card', () => {
    const game = createNewGame()
    const survivor = owned(game, 'light-strazh')
    const dead = owned(game, 'darkness-mechnik')
    survivor.xp = 50
    dead.xp = 50

    applyRunXp(
      game.owned,
      {
        [survivor.cardId]: stats(survivor.cardId, false),
        [dead.cardId]: stats(dead.cardId, true),
      },
      'evacuated',
    )

    expect(survivor.xp).toBe(50 + balance.xp.evacuateBonus)
    expect(dead.xp).toBe(50 + balance.xp.evacuateBonus)
  })

  it('adds per-hit xp on top of the outcome bonus', () => {
    const game = createNewGame()
    const survivor = owned(game, 'light-strazh')
    const dead = owned(game, 'darkness-mechnik')
    survivor.xp = 50
    dead.xp = 50

    const deltas = applyRunXp(
      game.owned,
      {
        [survivor.cardId]: stats(survivor.cardId, false, 3),
        [dead.cardId]: stats(dead.cardId, true, 1),
      },
      'cleared',
    )

    const survivorHitsXp = xpFromHits(3)
    const deadHitsXp = xpFromHits(1)

    expect(survivor.xp).toBe(
      50 + survivorHitsXp + balance.xp.bossClearBonus,
    )
    expect(dead.xp).toBe(50 + deadHitsXp + balance.xp.bossClearBonus)
    expect(deltas.map((delta) => delta.delta)).toEqual([
      survivorHitsXp + balance.xp.bossClearBonus,
      deadHitsXp + balance.xp.bossClearBonus,
    ])
  })

  it('awards only per-hit xp on failure, with no penalty', () => {
    const game = createNewGame()
    const first = owned(game, 'light-strazh')
    const second = owned(game, 'darkness-mechnik')
    first.xp = 50
    second.xp = 50

    applyRunXp(
      game.owned,
      {
        [first.cardId]: stats(first.cardId, false, 4),
        [second.cardId]: stats(second.cardId, true, 2),
      },
      'failed',
    )

    expect(first.xp).toBe(50 + xpFromHits(4))
    expect(second.xp).toBe(50 + xpFromHits(2))
  })
})

describe('collection helpers', () => {
  it('reports xp progress within the current level band', () => {
    const game = createNewGame()
    const card = owned(game, 'light-strazh')
    card.xp = level2At / 2

    const progress = xpProgress(card)

    expect(progress.requiredXp).toBe(level2At)
    expect(progress.ratio).toBe(0.5)
    expect(progress.atMaxLevel).toBe(false)
  })

  it('uses the art of the current level', () => {
    const card = loadCards().find((item) => item.id === 'light-strazh')!
    expect(artForLevel(card, 1)?.art).toBe('art/light-strazh-1.png')
    expect(artForLevel(card, 2)?.art).toBe('art/light-strazh-2.png')
  })
})
