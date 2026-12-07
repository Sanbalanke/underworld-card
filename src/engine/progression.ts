import { balance } from './balance.ts'
import { loadCards } from './cards.ts'
import type { MetaState, OwnedCard } from './meta.ts'
import type { RunCardStats } from './runStats.ts'
import { FACTIONS, type Card, type CardLevel, type Faction } from './types.ts'
import { applyXpDelta, levelFloor, xpFromHits } from './xp.ts'

export type RunOutcome = 'cleared' | 'evacuated' | 'failed'

export interface RunXpDelta {
  cardId: string
  /** Total applied XP: `hitXp + outcomeBonus`. */
  delta: number
  /** Prototype XP-01: per-hit part of the reward. */
  hitXp: number
  /** Prototype XP-01: flat end-of-run bonus for every squad card. */
  outcomeBonus: number
  xpBefore: number
  xpAfter: number
}

/**
 * End-of-run XP (XP-01): one point per landed hit plus a flat outcome bonus
 * for every card in the squad, dead or alive, boss slot included. There are no
 * losses in the prototype, so the total is never negative. It is applied once
 * through `applyXpDelta`, which also keeps the current level floor.
 */
export function applyRunXp(
  owned: OwnedCard[],
  runStats: Record<string, RunCardStats>,
  outcome: RunOutcome,
): RunXpDelta[] {
  const outcomeBonus =
    outcome === 'cleared'
      ? balance.xp.bossClearBonus
      : outcome === 'evacuated'
        ? balance.xp.evacuateBonus
        : 0
  const deltas: RunXpDelta[] = []

  for (const stats of Object.values(runStats)) {
    const card = owned.find((item) => item.cardId === stats.cardId)
    if (!card) continue

    const hitXp = xpFromHits(stats.hits ?? 0)
    const delta = hitXp + outcomeBonus
    const before = card.xp
    card.xp = applyXpDelta(before, delta)
    deltas.push({
      cardId: card.cardId,
      delta: card.xp - before,
      hitXp,
      outcomeBonus,
      xpBefore: before,
      xpAfter: card.xp,
    })
  }

  return deltas
}

export type LevelUpBlockReason =
  | 'unknown-card'
  | 'max-level'
  | 'not-enough-xp'
  | 'not-enough-stones'

export interface LevelUpCheck {
  ok: boolean
  reason: LevelUpBlockReason | null
  cardId: string
  /** Current level before the attempted upgrade. */
  level: number
  /** Target level. */
  nextLevel: number
  xp: number
  requiredXp: number
  cost: number
  stones: number
}

const LEVEL_UP_COSTS: readonly (number | null)[] = [
  null,
  null,
  balance.economy.stoneCostLevel2,
  balance.economy.stoneCostLevel3,
]

function cardDefinition(cardId: string, cards: readonly Card[]): Card | undefined {
  return cards.find((card) => card.id === cardId)
}

/** Checks whether a card can be upgraded without mutating the state. */
export function checkLevelUp(
  state: MetaState,
  cardId: string,
  cards: readonly Card[] = loadCards(),
): LevelUpCheck {
  const card = state.owned.find((item) => item.cardId === cardId)

  if (!card) {
    return {
      ok: false,
      reason: 'unknown-card',
      cardId,
      level: 0,
      nextLevel: 0,
      xp: 0,
      requiredXp: 0,
      cost: 0,
      stones: state.stones,
    }
  }

  const nextLevel = card.level + 1
  const definition = cardDefinition(cardId, cards)

  if (!definition || nextLevel > definition.levels.length) {
    return {
      ok: false,
      reason: 'max-level',
      cardId,
      level: card.level,
      nextLevel: card.level,
      xp: card.xp,
      requiredXp: 0,
      cost: 0,
      stones: state.stones,
    }
  }

  const requiredXp = levelFloor(nextLevel)
  const cost = LEVEL_UP_COSTS[nextLevel] ?? 0

  if (card.xp < requiredXp) {
    return {
      ok: false,
      reason: 'not-enough-xp',
      cardId,
      level: card.level,
      nextLevel,
      xp: card.xp,
      requiredXp,
      cost,
      stones: state.stones,
    }
  }

  if (state.stones < cost) {
    return {
      ok: false,
      reason: 'not-enough-stones',
      cardId,
      level: card.level,
      nextLevel,
      xp: card.xp,
      requiredXp,
      cost,
      stones: state.stones,
    }
  }

  return {
    ok: true,
    reason: null,
    cardId,
    level: card.level,
    nextLevel,
    xp: card.xp,
    requiredXp,
    cost,
    stones: state.stones,
  }
}

/**
 * Spends stones and raises the card level. XP is not spent: level is gated by
 * stones, while XP only has to reach the next cumulative threshold.
 */
export function levelUp(
  state: MetaState,
  cardId: string,
  cards: readonly Card[] = loadCards(),
): LevelUpCheck {
  const check = checkLevelUp(state, cardId, cards)
  if (!check.ok) return check

  const card = state.owned.find((item) => item.cardId === cardId)
  if (!card) return check

  card.level = check.nextLevel
  state.stones -= check.cost

  return {
    ...check,
    level: card.level,
    stones: state.stones,
  }
}

export interface XpProgress {
  xp: number
  level: number
  currentFloor: number
  nextFloor: number
  requiredXp: number
  /** Clamped 0..1 progress within the current level band. */
  ratio: number
  atMaxLevel: boolean
}

/** XP bar data for the collection view; no formulas live in the scene. */
export function xpProgress(
  card: OwnedCard,
  cards: readonly Card[] = loadCards(),
): XpProgress {
  const definition = cardDefinition(card.cardId, cards)
  const nextLevel = card.level + 1
  const atMaxLevel = !definition || nextLevel > definition.levels.length
  const currentFloor = levelFloor(card.level)
  const nextFloor = atMaxLevel ? currentFloor : levelFloor(nextLevel)
  const span = nextFloor - currentFloor
  const ratio =
    atMaxLevel || span <= 0
      ? 1
      : Math.min(Math.max((card.xp - currentFloor) / span, 0), 1)

  return {
    xp: card.xp,
    level: card.level,
    currentFloor,
    nextFloor,
    requiredXp: nextFloor,
    ratio,
    atMaxLevel,
  }
}

/** The art for a 1-based card level. */
export function artForLevel(card: Card, level: number): CardLevel | null {
  return card.levels[level - 1] ?? null
}

/**
 * Adds faction bosses to the collection when at least the configured number of
 * cards of that faction reached the configured level. Idempotent: owned bosses
 * are never duplicated. Returns ids of bosses added by this call.
 */
export function unlockBosses(
  state: MetaState,
  cards: readonly Card[] = loadCards(),
): string[] {
  const definitions = new Map(cards.map((card) => [card.id, card]))
  const ownedIds = new Set(state.owned.map((card) => card.cardId))
  const levelCounts = new Map<Faction, number>()

  for (const owned of state.owned) {
    const definition = definitions.get(owned.cardId)
    if (!definition) continue
    if (owned.level < balance.progression.bossUnlockMinLevel) continue
    levelCounts.set(definition.faction, (levelCounts.get(definition.faction) ?? 0) + 1)
  }

  const unlocked: string[] = []

  for (const faction of FACTIONS) {
    if ((levelCounts.get(faction) ?? 0) < balance.progression.bossUnlockCards) continue

    const boss = cards.find((card) => card.faction === faction && card.isBoss)
    if (!boss) continue

    if (!state.unlockedBosses.includes(boss.id)) {
      state.unlockedBosses.push(boss.id)
    }

    if (!ownedIds.has(boss.id)) {
      state.owned.push({ cardId: boss.id, level: 1, xp: 0 })
      ownedIds.add(boss.id)
      unlocked.push(boss.id)
    }
  }

  return unlocked
}
