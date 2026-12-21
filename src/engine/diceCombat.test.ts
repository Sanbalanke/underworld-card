import { describe, expect, it } from 'vitest'
import {
  advanceDiceRound,
  autoPlayDiceDuel,
  createDiceCombat,
  previewDefense,
  resolveRound,
  setDie,
  type DiceCombatState,
} from './diceCombat.ts'
import type { Combatant } from './combat.ts'

function fighter(overrides: Partial<Combatant> = {}): Combatant {
  return {
    cardId: 'a',
    faction: 'light',
    cls: 'warrior',
    atk: 10,
    maxHp: 100,
    hp: 100,
    dmg: [8, 8],
    speed: 3,
    ...overrides,
  }
}

function manual(state: DiceCombatState): void {
  // deterministic round setup for formula checks
  state.playerDice = [3, 3, 3]
  state.enemyDice = [2, 2, 2]
  state.playerPlacement = [null, null, null]
  state.enemyPlacement = [null, null, null]
  state.enemyStunned = false
  state.enemyPlacement = ['fast', 'fast', 'fast']
  state.intent = {
    attack: 'fast',
    defense: null,
    recovery: false,
    attackRange: [2, 6],
    defenseRange: null,
    recoveryRange: null,
    attackSum: 6,
    defenseSum: 0,
    recoverySum: 0,
    stunned: false,
  }
}

describe('dice combat (CBT-01)', () => {
  it('confirms only after all three dice are placed', () => {
    const state = createDiceCombat(fighter(), fighter({ cardId: 'b' }), { seed: 1 })
    expect(resolveRound(state)).toBe(false)
    expect(setDie(state, 0, 'fast')).toBe(true)
    expect(resolveRound(state)).toBe(false)
    setDie(state, 1, 'fast')
    setDie(state, 2, 'fast')
    expect(resolveRound(state)).toBe(true)
  })

  it('allows all three dice in one slot and only one attack/defense card', () => {
    const state = createDiceCombat(fighter(), fighter({ cardId: 'b' }), { seed: 2 })
    expect(setDie(state, 0, 'fast')).toBe(true)
    expect(setDie(state, 1, 'power')).toBe(false)
    expect(setDie(state, 1, 'fast')).toBe(true)
    expect(setDie(state, 2, 'fast')).toBe(true)
    // moving from attack to defense is allowed, while a second defense card is not
    expect(setDie(state, 0, 'dodge')).toBe(true)
    expect(setDie(state, 1, 'parry')).toBe(false)
    expect(setDie(state, 1, 'dodge')).toBe(true)
    expect(setDie(state, 2, 'dodge')).toBe(true)
  })

  it('applies contest counter: strict block with Break, partial reduction below attack', () => {
    const blockedState = createDiceCombat(
      fighter({ hp: 100, maxHp: 100 }),
      fighter({ cardId: 'b', hp: 100, maxHp: 100, dmg: [6, 6] }),
      { seed: 3 },
    )
    manual(blockedState)
    // 3 dice on parry = 9 > enemy fast 6: full block, no return damage, +1 Break.
    setDie(blockedState, 0, 'parry')
    setDie(blockedState, 1, 'parry')
    setDie(blockedState, 2, 'parry')
    blockedState.peeked = true
    expect(previewDefense(blockedState, 'parry')).toMatchObject({
      correct: true,
      blocked: true,
      riposteMin: 0,
      riposteMax: 0,
    })
    expect(resolveRound(blockedState)).toBe(true)
    expect(blockedState.enemy.hp).toBe(100)
    expect(blockedState.player.hp).toBe(100)
    expect(blockedState.breakMeter).toBe(1)

    const partialState = createDiceCombat(
      fighter({ hp: 100, maxHp: 100 }),
      fighter({ cardId: 'b', hp: 100, maxHp: 100, dmg: [6, 6] }),
      { seed: 3 },
    )
    manual(partialState)
    // One parry die = 3 <= enemy fast 6: net 3, damage 3 * 6 = 18,
    // no Break and no return damage.
    setDie(partialState, 0, 'parry')
    setDie(partialState, 1, 'recovery')
    setDie(partialState, 2, 'recovery')
    partialState.peeked = true
    expect(previewDefense(partialState, 'parry')).toMatchObject({
      correct: true,
      blocked: false,
      netMin: 18,
      netMax: 18,
      riposteMin: 0,
      riposteMax: 0,
    })
    expect(resolveRound(partialState)).toBe(true)
    expect(partialState.player.hp).toBe(82)
    expect(partialState.enemy.hp).toBe(100)
    expect(partialState.breakMeter).toBe(0)
    expect(
      partialState.events.some(
        (event) => event.type === 'hit' && event.partial === true,
      ),
    ).toBe(true)
  })

  it('deals full damage when the defense does not counter the attack', () => {
    const state = createDiceCombat(
      fighter({ hp: 100, maxHp: 100 }),
      fighter({ cardId: 'b', hp: 1000, maxHp: 1000, dmg: [7, 7] }),
      { seed: 4 },
    )
    manual(state)
    // manual places enemy fast on all three dice (sum 6) with dmg 2? test uses [7,7]
    // enemy fast 6 * 7 = 42; player has 100 -> 58
    setDie(state, 0, 'dodge')
    setDie(state, 1, 'dodge')
    setDie(state, 2, 'dodge')
    resolveRound(state)
    expect(state.player.hp).toBe(58)
    expect(state.enemy.hp).toBe(1000)
    expect(state.breakMeter).toBe(0)
  })

  it('recovers stamina before costs, gates unaffordable cards and never halves attacks', () => {
    const state = createDiceCombat(fighter({ hp: 1000, maxHp: 1000 }), fighter({ cardId: 'b', hp: 1000, maxHp: 1000, dmg: [8, 8] }), { seed: 5 })
    manual(state)
    state.enemyPlacement = [null, null, null]
    state.intent.attack = null
    state.intent.attackRange = null
    state.intent.attackSum = 0
    state.stamina = 5
    // CBT-06: max stamina is 10, fast costs 4. 2 dice recovery (+3) + 1 die
    // fast: 5+3 caps at 10 (here 8), then pays 4 = 4.
    expect(state.maxStamina).toBe(10)
    setDie(state, 0, 'recovery')
    setDie(state, 1, 'recovery')
    setDie(state, 2, 'fast')
    resolveRound(state)
    expect(state.stamina).toBe(4)

    // The hard gate uses the new fast cost: at 3 stamina fast is rejected,
    // at 4 it is accepted; power (4) is rejected at 0.
    state.phase = 'planning'
    state.playerPlacement = [null, null, null]
    state.focusUsed = null
    state.stamina = 3
    state.playerDice = [4, 4, 4]
    state.enemyPlacement = [null, null, null]
    state.intent.attack = null
    state.intent.attackRange = null
    state.intent.attackSum = 0
    expect(setDie(state, 0, 'fast')).toBe(false)
    state.stamina = 4
    expect(setDie(state, 0, 'fast')).toBe(true)
    expect(setDie(state, 1, 'recovery')).toBe(true)
    state.phase = 'planning'
    state.playerPlacement = [null, null, null]
    state.stamina = 0
    state.playerDice = [4, 4, 4]
    // Power (cost 4) is rejected at 0 stamina; zero-cost recovery still works.
    expect(setDie(state, 0, 'power')).toBe(false)
    expect(setDie(state, 0, 'recovery')).toBe(true)
    expect(setDie(state, 1, 'recovery')).toBe(true)
    expect(setDie(state, 2, 'recovery')).toBe(true)
    resolveRound(state)
    expect(state.stamina).toBe(5)

    // Enemy stamina starts at 10, is spent on its cards and can block a stale
    // unaffordable plan ("enemy cannot use X") instead of acting for free.
    expect(state.enemyMaxStamina).toBe(10)
    expect(state.enemyStamina).toBe(10)
    state.enemyStamina = 1
    state.enemyPlacement = ['fast', 'fast', 'fast']
    state.enemyStunned = false
    state.intent.attack = 'fast'
    state.intent.attackRange = [0, 0]
    state.intent.attackSum = 0
    state.phase = 'planning'
    state.playerPlacement = ['recovery', 'recovery', 'recovery']
    state.focusUsed = null
    state.stamina = 10
    state.playerDice = [1, 1, 1]
    state.enemy.dmg = [0, 0]
    resolveRound(state)
    const blocked = state.events.find(
      (event) => event.type === 'enemyBlocked' && event.action === 'fast',
    )
    expect(blocked).toBeDefined()
    expect(state.enemyStamina).toBe(1)

    // With enough stamina, attacks deal full damage (no ×½ penalty).
    state.phase = 'planning'
    state.playerPlacement = [null, null, null]
    state.focusUsed = null
    state.stamina = 4
    state.playerDice = [4, 4, 4]
    state.enemyPlacement = [null, null, null]
    state.intent.attack = null
    state.intent.attackRange = null
    state.intent.attackSum = 0
    const hpBefore = state.enemy.hp
    expect(setDie(state, 0, 'power')).toBe(true)
    expect(setDie(state, 1, 'power')).toBe(true)
    expect(setDie(state, 2, 'power')).toBe(true)
    resolveRound(state)
    expect(hpBefore - state.enemy.hp).toBe(96)
    expect(state.stamina).toBe(0)
  })

  it('focus sacrifices a die, locks it and allows only one focus per round', () => {
    const state = createDiceCombat(fighter(), fighter({ cardId: 'b' }), { seed: 6 })
    const before = state.playerDice.slice()
    expect(setDie(state, 0, 'peek')).toBe(true)
    expect(state.peeked).toBe(true)
    expect(state.focusUsed).toBe('peek')
    expect(setDie(state, 0, null)).toBe(false)
    expect(setDie(state, 1, 'reroll')).toBe(false)
    expect(state.playerDice).toEqual(before)
  })

  it('rerolls the other two dice and locks the sacrificed one', () => {
    const state = createDiceCombat(fighter(), fighter({ cardId: 'b' }), { seed: 7 })
    state.playerDice = [6, 5, 4]
    expect(setDie(state, 0, 'reroll')).toBe(true)
    expect(state.focusUsed).toBe('reroll')
    expect(state.playerPlacement[0]).toBe('reroll')
    expect(state.playerPlacement[1]).toBeNull()
    expect(state.playerPlacement[2]).toBeNull()
    expect(setDie(state, 0, null)).toBe(false)
  })

  it('stuns the enemy and doubles the next player hit when Break fills', () => {
    const state = createDiceCombat(
      fighter({ hp: 500, maxHp: 500, dmg: [8, 8], speed: 5 }),
      fighter({ cardId: 'b', hp: 1000, maxHp: 1000, dmg: [5, 5], speed: 3 }),
      { seed: 8 },
    )
    manual(state)
    state.breakMeter = 2
    // 3 dice on parry = 9, full block fills Break to three; no return damage.
    expect(setDie(state, 0, 'parry')).toBe(true)
    expect(setDie(state, 1, 'parry')).toBe(true)
    expect(setDie(state, 2, 'parry')).toBe(true)
    expect(resolveRound(state)).toBe(true)
    expect(state.enemy.hp).toBe(1000)
    expect(state.player.hp).toBe(500)
    expect(state.breakMeter).toBe(0)
    expect(state.stunPending).toBe(true)
    expect(state.doubleNextHit).toBe(true)

    expect(advanceDiceRound(state)).toBe(true)
    expect(state.round).toBe(2)
    expect(state.enemyStunned).toBe(true)
    expect(state.intent.stunned).toBe(true)
    expect(state.intent.attack).toBeNull()
    expect(state.intent.defense).toBeNull()

    state.playerDice = [3, 3, 3]
    expect(setDie(state, 0, 'fast')).toBe(true)
    expect(setDie(state, 1, 'fast')).toBe(true)
    expect(setDie(state, 2, 'fast')).toBe(true)
    expect(resolveRound(state)).toBe(true)
    // Enemy skips the turn; 9 * 8 = 72 doubled to 144.
    expect(state.enemy.hp).toBe(856)
    expect(state.player.hp).toBe(500)
    expect(state.doubleNextHit).toBe(false)
    expect(state.enemyStunned).toBe(false)
  })

  it('does not let a card killed by the first strike hit back', () => {
    const state = createDiceCombat(
      fighter({ hp: 100, maxHp: 100, dmg: [100, 100], speed: 5 }),
      fighter({ cardId: 'b', hp: 10, maxHp: 10, dmg: [100, 100], speed: 3 }),
      { seed: 9 },
    )
    manual(state)
    expect(setDie(state, 0, 'fast')).toBe(true)
    expect(setDie(state, 1, 'fast')).toBe(true)
    expect(setDie(state, 2, 'fast')).toBe(true)
    expect(resolveRound(state)).toBe(true)
    expect(state.winner).toBe('player')
    expect(state.enemy.hp).toBe(0)
    expect(state.player.hp).toBe(100)
  })

  it('auto policy finishes a full duel deterministically', () => {
    const a = createDiceCombat(fighter(), fighter({ cardId: 'b' }), { seed: 42 })
    const b = createDiceCombat(fighter(), fighter({ cardId: 'b' }), { seed: 42 })
    autoPlayDiceDuel(a)
    autoPlayDiceDuel(b)
    expect(a.winner).not.toBeNull()
    expect(a.winner).toBe(b.winner)
    expect(a.round).toBe(b.round)
    expect(a.player.hp).toBe(b.player.hp)
    expect(a.enemy.hp).toBe(b.enemy.hp)
  })
})
