import { describe, expect, it } from 'vitest'
import { COMBAT_CLASSES, FACTIONS } from '../engine/types.ts'
import { createDemoFight } from './demoFight.ts'

describe('createDemoFight', () => {
  it('builds a full-hp player and enemy from cards.json', () => {
    const fight = createDemoFight()

    for (const fighter of [fight.player, fight.enemy]) {
      expect(fighter.name.length).toBeGreaterThan(0)
      expect(fighter.combatant.maxHp).toBeGreaterThan(0)
      expect(fighter.combatant.hp).toBe(fighter.combatant.maxHp)
      expect(fighter.combatant.atk).toBeGreaterThan(0)
      expect(FACTIONS).toContain(fighter.combatant.faction)
      expect(COMBAT_CLASSES).toContain(fighter.combatant.cls)
    }
  })

  it('uses two different cards', () => {
    const fight = createDemoFight()
    expect(fight.player.combatant.cardId).not.toBe(fight.enemy.combatant.cardId)
  })

  it('is deterministic', () => {
    expect(createDemoFight()).toEqual(createDemoFight())
  })
})
