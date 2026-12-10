import {
  applyPostRound,
  applyPreCombat,
  type ArtifactLoadout,
} from './artifacts.ts'
import { balance } from './balance.ts'
import {
  createCombat,
  tick,
  type Combatant,
  type CombatState,
  type Side,
} from './combat.ts'
import {
  applyCombatToStats,
  createCardStats,
  mergeStats,
  type RunCard,
  type RunCardStats,
} from './runStats.ts'
import type { Faction } from './types.ts'

export type DeploymentErrorCode =
  | 'finished'
  | 'unknown-card'
  | 'eliminated'
  | 'boss-not-allowed'
  | 'rotation-locked'

export class DeploymentError extends Error {
  readonly code: DeploymentErrorCode

  constructor(code: DeploymentErrorCode, message: string) {
    super(message)
    this.name = 'DeploymentError'
    this.code = code
  }
}

export interface RotationEntry {
  lastFoughtRound: number | null
  benchedAtRound: number | null
}

export interface DungeonRoundResult {
  round: number
  cardId: string
  enemyCardId: string
  winner: Side
  hpBefore: number
  hpAfter: number
  healed: number
  stats: RunCardStats
  combat: CombatState
}

/**
 * A round whose combat has been created but not resolved yet. The view uses
 * this to animate the duel before committing the exact same `CombatState`.
 */
export interface PreparedDungeonRound {
  cardId: string
  card: RunCard
  enemy: Combatant
  hpBefore: number
  combat: CombatState
}

export interface DungeonOptions {
  seed?: number
  artifacts?: ArtifactLoadout
  /**
   * Explicit banner traits for the player. When omitted, the dungeon derives
   * them from boss cards in the squad, matching the pre-meta behaviour.
   */
  playerTraits?: readonly Faction[]
  /** Boss faction of this dungeon; enemy traits activate only for it. */
  bossFaction?: Faction | null
}

export interface DungeonState {
  seed: number
  round: number
  artifacts: ArtifactLoadout
  /** Banner traits captured when the run starts. Optional for older saves. */
  playerTraits?: Faction[]
  /** Boss faction of this dungeon. Optional for older saves. */
  bossFaction?: Faction | null
  cards: RunCard[]
  activeCardId: string | null
  eliminated: string[]
  rotation: Record<string, RotationEntry>
  stats: Record<string, RunCardStats>
  results: DungeonRoundResult[]
  finished: boolean
}

export function createDungeon(cards: RunCard[], options: DungeonOptions = {}): DungeonState {
  if (cards.length === 0) throw new Error('dungeon squad must not be empty')

  const artifacts = options.artifacts ?? []
  const ids = new Set<string>()
  const playerTraits = options.playerTraits
    ? Array.from(new Set(options.playerTraits))
    : Array.from(
        new Set(cards.filter((card) => card.isBoss).map((card) => card.faction)),
      )
  const state: DungeonState = {
    seed: options.seed ?? balance.combat.defaultSeed,
    round: 1,
    artifacts,
    playerTraits,
    bossFaction: options.bossFaction ?? null,
    cards: [],
    activeCardId: null,
    eliminated: [],
    rotation: {},
    stats: {},
    results: [],
    finished: false,
  }

  for (const card of cards) {
    if (ids.has(card.cardId)) throw new Error(`duplicate card id: ${card.cardId}`)
    ids.add(card.cardId)
    // Artifact stats are baked in once when the squad enters the run, so they
    // never stack between rounds.
    state.cards.push(applyPreCombat({ ...card, hp: card.maxHp }, artifacts))
    state.rotation[card.cardId] = { lastFoughtRound: null, benchedAtRound: null }
    state.stats[card.cardId] = createCardStats(card.cardId)
  }

  return state
}

function findCard(state: DungeonState, cardId: string): RunCard | undefined {
  return state.cards.find((card) => card.cardId === cardId)
}

export function isEliminated(state: DungeonState, cardId: string): boolean {
  return state.eliminated.includes(cardId)
}

export function isBossRound(state: DungeonState): boolean {
  return state.round === balance.dungeon.bossCardDeployRound
}

function rotationAllows(state: DungeonState, cardId: string): boolean {
  const entry = state.rotation[cardId]
  if (!entry || entry.benchedAtRound === null) return true

  const others = state.cards.filter(
    (card) =>
      card.cardId !== cardId && !card.isBoss && !isEliminated(state, card.cardId),
  )

  return others.every((card) => {
    const other = state.rotation[card.cardId]
    return other.lastFoughtRound !== null && other.lastFoughtRound > entry.benchedAtRound!
  })
}

export function canDeployCard(state: DungeonState, cardId: string): boolean {
  if (state.finished) return false

  const card = findCard(state, cardId)
  if (!card || isEliminated(state, cardId)) return false

  if (card.isBoss) return isBossRound(state)
  return rotationAllows(state, cardId)
}

export function availableCardIds(state: DungeonState): string[] {
  return state.cards
    .filter((card) => canDeployCard(state, card.cardId))
    .map((card) => card.cardId)
}

/**
 * A run is stuck as soon as the current round has no deployable card at all:
 * every regular card eliminated or benched by rotation while the boss is still
 * locked behind `bossCardDeployRound`. That counts as a failure even though
 * some cards (the boss) technically survived.
 */
export function isStuck(state: DungeonState): boolean {
  return !state.finished && availableCardIds(state).length === 0
}

function assertDeployable(state: DungeonState, cardId: string): void {
  if (state.finished) {
    throw new DeploymentError('finished', 'dungeon is already finished')
  }

  const card = findCard(state, cardId)
  if (!card) {
    throw new DeploymentError('unknown-card', `unknown card: ${cardId}`)
  }
  if (isEliminated(state, cardId)) {
    throw new DeploymentError('eliminated', `card is eliminated: ${cardId}`)
  }
  if (card.isBoss && !isBossRound(state)) {
    throw new DeploymentError(
      'boss-not-allowed',
      `boss card can only be deployed in round ${balance.dungeon.bossCardDeployRound}`,
    )
  }
  if (!card.isBoss && !rotationAllows(state, cardId)) {
    throw new DeploymentError(
      'rotation-locked',
      `card is benched until every other card has fought: ${cardId}`,
    )
  }
}

function bannerTraits(state: DungeonState): Faction[] {
  const factions = state.cards
    .filter((card) => card.isBoss && !isEliminated(state, card.cardId))
    .map((card) => card.faction)
  return Array.from(new Set(factions))
}

/**
 * A player card's trait belongs to its own faction only. The faction is active
 * when the squad carries a boss banner of that faction, so different factions
 * in one squad do not grant each other's traits.
 */
export function playerTraitsFor(state: DungeonState, card: RunCard): Faction[] {
  if (!balance.traitActivation.playerRequiresBossBanner) return [card.faction]

  const banner = state.playerTraits ?? bannerTraits(state)
  return banner.includes(card.faction) ? [card.faction] : []
}

/** Enemy traits are limited to the faction of this dungeon's boss. */
export function enemyTraitsFor(state: DungeonState, enemy: Combatant): Faction[] {
  if (!balance.traitActivation.enemyRequiresDungeonBossFaction) {
    return [enemy.faction]
  }

  return state.bossFaction === enemy.faction ? [enemy.faction] : []
}

function benchPrevious(state: DungeonState, nextCardId: string): void {
  if (state.activeCardId === null || state.activeCardId === nextCardId) return

  const previous = state.rotation[state.activeCardId]
  if (previous) previous.benchedAtRound = state.round - 1
}

/**
 * Validates deployment and creates the combat for this round without mutating
 * the run. Safe to call before the view animates; `finishDungeonRound` commits.
 */
export function prepareDungeonRound(
  state: DungeonState,
  cardId: string,
  enemy: Combatant,
): PreparedDungeonRound {
  assertDeployable(state, cardId)

  const card = findCard(state, cardId)!
  const hpBefore = card.hp
  const combat = createCombat(card, enemy, {
    seed: state.seed,
    playerTraits: playerTraitsFor(state, card),
    enemyTraits: enemyTraitsFor(state, enemy),
    playerArtifacts: state.artifacts,
  })

  return { cardId, card, enemy, hpBefore, combat }
}

/** Applies a (possibly animated) combat result to the run. */
export function finishDungeonRound(
  state: DungeonState,
  prepared: PreparedDungeonRound,
): DungeonRoundResult {
  const { cardId, card, enemy, hpBefore, combat } = prepared

  benchPrevious(state, cardId)

  const entry = state.rotation[cardId]!
  entry.benchedAtRound = null
  entry.lastFoughtRound = state.round

  const winner: Side = combat.winner ?? 'enemy'
  // A card that reaches 0 hp is dead even if the enemy died first, so it
  // cannot carry a zero-hp "win" into the next round.
  const cardDied = combat.player.hp <= 0

  const roundStats = createCardStats(cardId)
  applyCombatToStats(roundStats, combat, 'player', cardDied)
  mergeStats(state.stats[cardId]!, roundStats)

  let healed = 0
  if (cardDied) {
    card.hp = 0
    state.eliminated.push(cardId)
    state.activeCardId = null
  } else {
    card.hp = Math.min(combat.player.hp, card.maxHp)
    state.activeCardId = cardId
    healed = applyPostRound(card, state.artifacts)
  }

  const result: DungeonRoundResult = {
    round: state.round,
    cardId,
    enemyCardId: enemy.cardId,
    winner,
    hpBefore,
    hpAfter: card.hp,
    healed,
    stats: roundStats,
    combat,
  }
  state.results.push(result)

  state.round += 1
  // The run ends when everyone is dead, when the rounds are over, or when the
  // new round has no deployable card (e.g. all regulars died on round 9 while
  // the still-locked boss survives). The last case is an immediate failure.
  state.finished =
    state.cards.every((item) => isEliminated(state, item.cardId)) ||
    state.round > balance.dungeon.bossRound ||
    isStuck(state)

  return result
}

export function playDungeonRound(
  state: DungeonState,
  cardId: string,
  enemy: Combatant,
): DungeonRoundResult {
  const prepared = prepareDungeonRound(state, cardId, enemy)
  while (!prepared.combat.winner) tick(prepared.combat)
  return finishDungeonRound(state, prepared)
}
