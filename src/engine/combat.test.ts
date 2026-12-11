import { describe, expect, it } from 'vitest'
import { applyPreCombat } from './artifacts.ts'
import { balance } from './balance.ts'
import {
  combatSpeed,
  createCombat,
  nextRandom,
  runCombat,
  tick,
  type CombatEvent,
  type CombatState,
  type Combatant,
} from './combat.ts'
import { mulberry32 } from './rng.ts'

function fighter(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'test-fighter',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    ...overrides,
  }
}

type HitEvent = Extract<CombatEvent, { type: 'hit' }>
type DeathEvent = Extract<CombatEvent, { type: 'death' }>
type ReviveEvent = Extract<CombatEvent, { type: 'revive' }>

function hitsOf(state: CombatState): HitEvent[] {
  return state.events.filter((event): event is HitEvent => event.type === 'hit')
}

function deathsOf(state: CombatState): DeathEvent[] {
  return state.events.filter((event): event is DeathEvent => event.type === 'death')
}

function revivesOf(state: CombatState): ReviveEvent[] {
  return state.events.filter((event): event is ReviveEvent => event.type === 'revive')
}

describe('createCombat', () => {
  it('emits combatStart first and stores the seed', () => {
    const state = createCombat(
      fighter({ cls: 'archer' }),
      fighter({ cls: 'warrior' }),
      { seed: 7 },
    )
    expect(state.events[0]).toEqual({ type: 'combatStart' })
    expect(state.seed).toBe(7)
    expect(state.rngSeed).toBe(7)
    expect(state.winner).toBeNull()
  })

  it('does not mutate the input combatants', () => {
    const player = fighter({ atk: 12 })
    const enemy = fighter({ hp: 55 })
    createCombat(player, enemy, { playerTraits: ['demon'] })
    expect(player).toEqual(fighter({ atk: 12 }))
    expect(enemy).toEqual(fighter({ hp: 55 }))
  })
})

describe('initiative', () => {
  it('lets the faster side strike first', () => {
    const state = createCombat(
      fighter({ cls: 'warrior' }),
      fighter({ cls: 'rider' }),
    )

    expect(state.turn).toBe('enemy')
    tick(state)
    expect(hitsOf(state)[0].src).toBe('enemy')
  })

  it('resolves equal speed with a seeded coin flip', () => {
    const playerFirst = createCombat(fighter(), fighter(), { seed: 42 })
    const playerEvent = playerFirst.events.find(
      (event) => event.type === 'initiative',
    )
    expect(playerEvent).toMatchObject({
      type: 'initiative',
      first: 'player',
      tieBreak: 'coinFlip',
      playerSpeed: balance.combat.classSpeed.warrior,
      enemySpeed: balance.combat.classSpeed.warrior,
    })
    expect(playerEvent?.roll).toBeGreaterThanOrEqual(0.5)
    expect(playerFirst.turn).toBe('player')
    tick(playerFirst)
    expect(hitsOf(playerFirst)[0].src).toBe('player')

    const enemyFirst = createCombat(fighter(), fighter(), { seed: 7 })
    const enemyEvent = enemyFirst.events.find(
      (event) => event.type === 'initiative',
    )
    expect(enemyEvent).toMatchObject({ type: 'initiative', first: 'enemy' })
    expect(enemyEvent?.roll).toBeLessThan(0.5)
    expect(enemyFirst.turn).toBe('enemy')
    tick(enemyFirst)
    expect(hitsOf(enemyFirst)[0].src).toBe('enemy')
  })

  it('grows effective speed with the card level', () => {
    const base = balance.combat.classSpeed.warrior
    expect(combatSpeed({ cls: 'warrior', level: 1 })).toBe(base)
    expect(combatSpeed({ cls: 'warrior', level: 2 })).toBe(base + 1)
    expect(combatSpeed({ cls: 'warrior', level: 3 })).toBe(base + 2)
  })

  it('logs the first striker and both speeds', () => {
    const state = createCombat(
      fighter({ cls: 'archer' }),
      fighter({ cls: 'warrior', level: 2 }),
    )

    expect(state.events[1]).toEqual({
      type: 'initiative',
      first: 'player',
      playerSpeed: balance.combat.classSpeed.archer,
      enemySpeed: balance.combat.classSpeed.warrior + 1,
    })
  })
})

describe('tick', () => {
  it('alternates single strikes and the player strikes first', () => {
    const state = createCombat(fighter(), fighter())

    tick(state)
    expect(state.player.hp).toBe(100)
    expect(state.enemy.hp).toBe(90)
    expect(hitsOf(state)).toHaveLength(1)
    expect(hitsOf(state)[0].src).toBe('player')

    tick(state)
    expect(state.player.hp).toBe(90)
    expect(state.enemy.hp).toBe(90)
    expect(hitsOf(state).map((event) => event.src)).toEqual(['player', 'enemy'])
  })

  it('applies the class matrix on each side strike', () => {
    // Level 2 warrior reaches speed 4, tying the mage and keeping this test
    // focused on the matrix rather than initiative.
    const state = createCombat(
      fighter({ cls: 'warrior', level: 2 }),
      fighter({ cls: 'mage' }),
    )
    tick(state)
    tick(state)

    const [playerHit, enemyHit] = hitsOf(state)
    expect(playerHit.dmg).toBe(10)
    expect(enemyHit.dmg).toBe(12)
    expect(state.player.hp).toBe(88)
    expect(state.enemy.hp).toBe(90)
  })

  it('floors fractional damage', () => {
    // Level 4 warrior reaches speed 6, tying the archer so the player opens.
    const state = createCombat(
      fighter({ atk: 9, cls: 'warrior', level: 4 }),
      fighter({ cls: 'archer' }),
    )
    tick(state)
    expect(hitsOf(state)[0].dmg).toBe(7)
  })

  it('counts only effective damage against remaining hp', () => {
    const state = createCombat(fighter({ atk: 10 }), fighter({ hp: 5 }))
    tick(state)
    const playerHit = hitsOf(state)[0]
    expect(playerHit.dmg).toBe(10)
    expect(playerHit.eff).toBe(5)
    expect(state.stats.player.dealt).toBe(10)
    expect(state.stats.player.effective).toBe(5)
    expect(state.stats.enemy.taken).toBe(5)
  })

  it('ends the fight on a lethal strike before the reply', () => {
    const state = createCombat(fighter({ atk: 100 }), fighter({ atk: 100, hp: 5 }))
    tick(state)

    expect(state.winner).toBe('player')
    expect(state.player.hp).toBe(100)
    expect(hitsOf(state)).toHaveLength(1)
    expect(deathsOf(state)).toEqual([{ type: 'death', side: 'enemy' }])
  })

  it('emits hit events with evade and crit flags disabled', () => {
    const state = createCombat(fighter(), fighter())
    tick(state)
    for (const hit of hitsOf(state)) {
      expect(hit.evade).toBe(false)
      expect(hit.crit).toBe(false)
    }
  })

  it('stops advancing after the combat is finished', () => {
    const state = runCombat(fighter({ atk: 500 }), fighter())
    const events = state.events.length
    tick(state)
    expect(state.events.length).toBe(events)
  })
})

describe('strike order', () => {
  it('lets the enemy strike only after surviving the player blow', () => {
    const state = createCombat(fighter({ hp: 5 }), fighter({ hp: 5 }))
    tick(state)

    expect(state.winner).toBe('player')
    expect(state.player.hp).toBe(5)
    expect(hitsOf(state).map((event) => event.src)).toEqual(['player'])
  })

  it('ends the fight on the enemy lethal strike before the next player blow', () => {
    const state = createCombat(fighter({ atk: 1, hp: 5 }), fighter({ atk: 100 }))
    tick(state)
    tick(state)

    expect(state.winner).toBe('enemy')
    expect(hitsOf(state).map((event) => event.src)).toEqual(['player', 'enemy'])
    expect(state.tick).toBe(2)
  })
})

describe('horde trait', () => {
  it('gives no bonus at full hp', () => {
    const state = createCombat(fighter({ atk: 10, hp: 100 }), fighter())
    tick(state)
    expect(hitsOf(state)[0].dmg).toBe(10)
  })

  it('adds attack for every missing hp step', () => {
    const state = createCombat(fighter({ atk: 10, hp: 50 }), fighter({ atk: 1 }), {
      playerTraits: ['horde'],
    })
    tick(state)
    expect(hitsOf(state)[0].dmg).toBe(15)
  })

  it('recalculates the bonus before each of its own strikes', () => {
    const state = createCombat(fighter({ atk: 10, hp: 50 }), fighter({ atk: 15 }), {
      playerTraits: ['horde'],
    })
    tick(state)
    tick(state)
    tick(state)
    expect(state.player.hp).toBe(35)
    const playerHits = hitsOf(state).filter((event) => event.src === 'player')
    expect(playerHits.map((event) => event.dmg)).toEqual([15, 16])
  })
})

describe('light trait', () => {
  it('suppresses every enemy trait', () => {
    const state = createCombat(fighter({ atk: 10 }), fighter({ hp: 10 }), {
      playerTraits: ['light'],
      enemyTraits: ['darkness'],
    })
    expect(state.events).toContainEqual({ type: 'suppress', side: 'enemy', faction: 'darkness' })
    expect(state.traits.enemy).toEqual([])

    tick(state)
    expect(revivesOf(state)).toHaveLength(0)
    expect(state.winner).toBe('player')
  })

  it('cancels both light traits on a mirror but keeps other traits', () => {
    const state = createCombat(fighter(), fighter(), {
      playerTraits: ['light', 'horde'],
      enemyTraits: ['light', 'demon'],
    })

    expect(state.traits.player).toEqual(['horde'])
    expect(state.traits.enemy).toEqual(['demon'])
    expect(state.events).toContainEqual({ type: 'suppress', side: 'player', faction: 'light' })
    expect(state.events).toContainEqual({ type: 'suppress', side: 'enemy', faction: 'light' })
    expect(state.events.some((event) => event.type === 'steal' && event.to === 'enemy')).toBe(true)
  })
})

describe('demon trait', () => {
  it('steals ten percent of the enemy max hp and one attack', () => {
    const state = createCombat(fighter(), fighter(), { playerTraits: ['demon'] })
    expect(state.player).toMatchObject({ atk: 11, maxHp: 110, hp: 110 })
    expect(state.enemy).toMatchObject({ maxHp: 90, hp: 90 })
    expect(state.events).toContainEqual({ type: 'steal', to: 'player', from: 'enemy', hp: 10, atk: 1 })
  })

  it('can kill the enemy before the first tick', () => {
    const state = createCombat(fighter(), fighter({ hp: 1 }), { playerTraits: ['demon'] })
    expect(state.enemy.hp).toBeLessThan(0)
    expect(state.winner).toBe('player')
    expect(deathsOf(state)).toEqual([{ type: 'death', side: 'enemy' }])
    expect(state.events.at(-1)).toMatchObject({ type: 'combatEnd', winner: 'player' })
    expect(hitsOf(state)).toHaveLength(0)
  })

  it('does nothing when both sides are demons', () => {
    const state = createCombat(fighter(), fighter(), {
      playerTraits: ['demon'],
      enemyTraits: ['demon'],
    })
    expect(state.events.some((event) => event.type === 'steal')).toBe(false)
    expect(state.player).toMatchObject({ atk: 10, maxHp: 100, hp: 100 })
    expect(state.enemy).toMatchObject({ atk: 10, maxHp: 100, hp: 100 })
  })
})

describe('darkness trait', () => {
  it('revives once at the lethal strike and the fight continues', () => {
    const state = createCombat(fighter({ atk: 100 }), fighter({ atk: 100 }), {
      playerTraits: ['darkness'],
      enemyTraits: ['darkness'],
    })

    tick(state)
    expect(revivesOf(state).map((event) => event.side)).toEqual(['enemy'])
    expect(revivesOf(state)[0].hp).toBe(50)
    expect(state.enemy.hp).toBe(50)
    expect(state.player.hp).toBe(100)

    tick(state)
    expect(revivesOf(state).map((event) => event.side)).toEqual(['enemy', 'player'])
    expect(state.player.hp).toBe(50)

    tick(state)
    expect(state.winner).toBe('player')
    expect(revivesOf(state)).toHaveLength(2)
    expect(deathsOf(state)).toEqual([{ type: 'death', side: 'enemy' }])
  })
})

describe('thorns artifact', () => {
  it('reflects damage back to the attacker on the owner strike', () => {
    const state = createCombat(fighter({ atk: 10 }), fighter({ atk: 10 }), {
      playerArtifacts: ['thorns'],
    })
    tick(state)
    tick(state)

    expect(state.player.hp).toBe(90)
    expect(state.enemy.hp).toBe(89)
    expect(state.events.filter((event) => event.type === 'thorns')).toEqual([
      { type: 'thorns', src: 'player', dst: 'enemy', dmg: 1, eff: 1 },
    ])
    expect(state.stats.player.dealt).toBe(11)
    expect(state.stats.player.effective).toBe(11)
    expect(state.stats.enemy.taken).toBe(11)
  })

  it('reflects from both sides when both carry thorns', () => {
    const state = createCombat(fighter({ atk: 10 }), fighter({ atk: 10 }), {
      playerArtifacts: ['thorns'],
      enemyArtifacts: ['thorns'],
    })
    tick(state)
    tick(state)

    expect(state.player.hp).toBe(89)
    expect(state.enemy.hp).toBe(89)
    expect(state.events.filter((event) => event.type === 'thorns')).toHaveLength(2)
  })

  it('reflects effective damage, never overkill', () => {
    const state = createCombat(fighter({ atk: 1000, hp: 100 }), fighter({ atk: 0, hp: 25 }), {
      enemyArtifacts: ['thorns'],
    })
    tick(state)

    expect(hitsOf(state)[0].eff).toBe(25)
    expect(state.player.hp).toBe(98)
    expect(state.events).toContainEqual({
      type: 'thorns',
      src: 'enemy',
      dst: 'player',
      dmg: 2,
      eff: 2,
    })
  })

  it('emits no thorns event without the artifact', () => {
    const state = createCombat(fighter(), fighter())
    tick(state)
    expect(state.events.some((event) => event.type === 'thorns')).toBe(false)
  })

  it('combines sharpening with enemy thorns', () => {
    const sharpened = applyPreCombat(fighter({ atk: 19 }), ['sharpening'])
    const state = createCombat(sharpened, fighter({ atk: 0, hp: 100 }), {
      enemyArtifacts: ['thorns'],
    })
    tick(state)

    expect(sharpened.atk).toBe(21)
    expect(state.enemy.hp).toBe(79)
    expect(state.player.hp).toBe(98)
    expect(state.events).toContainEqual({
      type: 'thorns',
      src: 'enemy',
      dst: 'player',
      dmg: 2,
      eff: 2,
    })
  })
})

describe('rng', () => {
  it('repeats the same sequence for the same seed', () => {
    const first = mulberry32(42)
    const second = mulberry32(42)
    const sequence = Array.from({ length: 5 }, () => first())
    expect(sequence).toEqual(Array.from({ length: 5 }, () => second()))
  })

  it('produces a different sequence for a different seed', () => {
    expect(mulberry32(42)()).not.toBe(mulberry32(43)())
  })

  it('advances and reproduces the rng stored in combat state', () => {
    const first = createCombat(fighter(), fighter(), { seed: 42 })
    const second = createCombat(fighter(), fighter(), { seed: 42 })
    expect(nextRandom(first)).toBe(nextRandom(second))
    expect(first.rngSeed).not.toBe(second.seed)
    expect(nextRandom(first)).toBe(nextRandom(second))
  })

  it('produces identical combats for the same seed', () => {
    const first = runCombat(fighter({ atk: 17 }), fighter({ atk: 11, hp: 70 }), { seed: 42 })
    const second = runCombat(fighter({ atk: 17 }), fighter({ atk: 11, hp: 70 }), { seed: 42 })
    expect(first.events).toEqual(second.events)
    expect(first.winner).toBe(second.winner)
  })
})

describe('runCombat', () => {
  it('finishes with a winner and combatEnd as the last event', () => {
    const state = runCombat(fighter(), fighter())
    expect(state.winner).not.toBeNull()
    expect(state.events.at(-1)).toMatchObject({ type: 'combatEnd', winner: state.winner })
    expect(state.tick).toBeGreaterThan(0)
  })
})
