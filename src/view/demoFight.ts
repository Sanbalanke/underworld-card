import { loadCards } from '../engine/cards.ts'
import type { Combatant } from '../engine/combat.ts'

export interface DemoFighter {
  combatant: Combatant
  name: string
}

export interface DemoFight {
  player: DemoFighter
  enemy: DemoFighter
}

const PLAYER_CARD_ID = 'horde-rubaka'
const ENEMY_CARD_ID = 'demon-iskra'

/**
 * Placeholder matchup for the combat view: two level-1 cards from cards.json.
 * The real run layer will hand its own combatants to the scene later.
 */
export function createDemoFight(): DemoFight {
  const cards = loadCards()
  return {
    player: fighter(cards, PLAYER_CARD_ID),
    enemy: fighter(cards, ENEMY_CARD_ID),
  }
}

function fighter(cards: ReturnType<typeof loadCards>, id: string): DemoFighter {
  const card = cards.find((item) => item.id === id)
  if (!card) throw new Error(`demo card not found: ${id}`)

  const level = card.levels[0]
  if (!level) throw new Error(`demo card has no levels: ${id}`)

  return {
    name: card.name,
    combatant: {
      cardId: card.id,
      faction: card.faction,
      cls: card.cls,
      atk: level.atk,
      maxHp: level.hp,
      hp: level.hp,
      dmg: level.dmg,
      speed: level.speed,
      level: 1,
    },
  }
}
