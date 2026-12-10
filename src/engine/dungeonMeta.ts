import rawDungeons from '../data/dungeons.json'
import { ARTIFACT_IDS, type ArtifactId, type ArtifactLoadout } from './artifacts.ts'
import { balance, DUNGEON_ARTIFACT_KEYS } from './balance.ts'
import { loadCards } from './cards.ts'
import type { Combatant } from './combat.ts'
import {
  createDungeon,
  finishDungeonRound,
  isStuck,
  playDungeonRound,
  type DungeonRoundResult,
  type DungeonState,
  type PreparedDungeonRound,
} from './dungeon.ts'
import { restockShop } from './economy.ts'
import {
  canEvacuateFrom,
  generateDungeonGraph,
  graphOutcome,
  type GraphRunState,
  type RunLedger,
} from './graphMeta.ts'
import { createMetaRun, MetaStore, type MetaRun, type MetaState } from './meta.ts'
import { applyRunXp, type RunOutcome, type RunXpDelta } from './progression.ts'
import { mulberry32 } from './rng.ts'
import {
  createCardStats,
  mergeStats,
  type RunCard,
  type RunCardStats,
} from './runStats.ts'
import { baseCardId } from './squad.ts'
import type { Card, Faction } from './types.ts'

export interface DungeonEnemyConfig {
  /** Card id from `cards.json`. */
  cardId: string
  /** 1-based level into `Card.levels`; enemies keep their own level. */
  level: number
}

export interface DungeonDefinition {
  id: string
  name: string
  /** Seed for combat and for the deterministic round-gold roll. */
  seed: number
  /** Nine regular rounds; the boss is a separate tenth round. */
  rounds: DungeonEnemyConfig[]
  boss: DungeonEnemyConfig
}

export interface StartRunOptions {
  seed?: number
  artifacts?: ArtifactLoadout
  playerTraits?: readonly Faction[]
}

export interface RunResolution {
  outcome: RunOutcome
  /** Round the run stopped on. */
  round: number
  gold: number
  stones: number
  xp: RunXpDelta[]
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPositiveInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value > 0
}

function parseEnemy(
  raw: unknown,
  path: string,
  byId: ReadonlyMap<string, Card>,
  issues: string[],
  expectBoss: boolean,
): DungeonEnemyConfig | undefined {
  if (!isRecord(raw)) {
    issues.push(`${path}: expected an object`)
    return undefined
  }

  const { cardId, level } = raw
  const idOk = isNonEmptyString(cardId)
  const levelOk = isPositiveInteger(level)

  if (!idOk) issues.push(`${path}.cardId: expected a non-empty string`)
  if (!levelOk) issues.push(`${path}.level: expected a positive integer`)

  const card = idOk ? byId.get(cardId) : undefined
  if (!card) {
    if (idOk) issues.push(`${path}.cardId: unknown card ${JSON.stringify(cardId)}`)
    return undefined
  }

  if (expectBoss && !card.isBoss) {
    issues.push(`${path}.cardId: expected a boss card, got ${card.id}`)
  }
  if (!expectBoss && card.isBoss) {
    issues.push(`${path}.cardId: boss cards belong to the boss slot, got ${card.id}`)
  }

  if (levelOk && level > card.levels.length) {
    issues.push(`${path}.level: ${level} exceeds ${card.id} levels`)
  }

  if (!levelOk || level > card.levels.length || card.isBoss !== expectBoss) {
    return undefined
  }

  return { cardId: card.id, level }
}

/**
 * Validates the dungeon data file against the card pool. The three dungeons
 * are intentionally data-driven: lineups can change without touching code.
 */
export function parseDungeonDefinitions(
  data: unknown,
  cards: readonly Card[] = loadCards(),
): DungeonDefinition[] {
  if (!isRecord(data)) throw new Error('dungeons: expected an object')
  if (!Array.isArray(data.dungeons)) {
    throw new Error('dungeons: expected an array')
  }

  const byId = new Map(cards.map((card) => [card.id, card]))
  const issues: string[] = []
  const definitions: DungeonDefinition[] = []
  const seenIds = new Set<string>()
  const seenBosses = new Set<string>()

  data.dungeons.forEach((raw, index) => {
    const path = `dungeons[${index}]`
    if (!isRecord(raw)) {
      issues.push(`${path}: expected an object`)
      return
    }

    const { id, name, seed, rounds, boss } = raw
    if (!isNonEmptyString(id)) issues.push(`${path}.id: expected a non-empty string`)
    else if (seenIds.has(id)) issues.push(`${path}.id: duplicate id ${JSON.stringify(id)}`)
    else seenIds.add(id)

    if (!isNonEmptyString(name)) issues.push(`${path}.name: expected a non-empty string`)
    if (!isFiniteNumber(seed)) issues.push(`${path}.seed: expected a finite number`)

    if (!Array.isArray(rounds)) {
      issues.push(`${path}.rounds: expected an array`)
    } else if (rounds.length !== balance.dungeon.rounds) {
      issues.push(`${path}.rounds: expected ${balance.dungeon.rounds} rounds`)
    }

    const parsedRounds: DungeonEnemyConfig[] = []
    if (Array.isArray(rounds)) {
      rounds.forEach((entry, roundIndex) => {
        const parsed = parseEnemy(
          entry,
          `${path}.rounds[${roundIndex}]`,
          byId,
          issues,
          false,
        )
        if (parsed) parsedRounds.push(parsed)
      })
    }

    const parsedBoss = parseEnemy(boss, `${path}.boss`, byId, issues, true)
    if (parsedBoss) {
      if (seenBosses.has(parsedBoss.cardId)) {
        issues.push(`${path}.boss: boss ${parsedBoss.cardId} is reused by another dungeon`)
      } else {
        seenBosses.add(parsedBoss.cardId)
      }
    }

    if (
      !isNonEmptyString(id) ||
      !isNonEmptyString(name) ||
      !isFiniteNumber(seed) ||
      parsedRounds.length !== balance.dungeon.rounds ||
      !parsedBoss
    ) {
      return
    }

    definitions.push({
      id,
      name,
      seed,
      rounds: parsedRounds,
      boss: parsedBoss,
    })
  })

  if (issues.length > 0) {
    throw new Error(`Invalid dungeons.json:\n- ${issues.join('\n- ')}`)
  }

  return definitions
}

let cachedDefinitions: DungeonDefinition[] | null = null

export function loadDungeonDefinitions(
  cards: readonly Card[] = loadCards(),
): DungeonDefinition[] {
  if (cachedDefinitions) return cachedDefinitions
  cachedDefinitions = parseDungeonDefinitions(rawDungeons, cards)
  return cachedDefinitions
}

export function dungeonDefinition(id: string): DungeonDefinition {
  const definition = loadDungeonDefinitions().find((entry) => entry.id === id)
  if (!definition) throw new Error(`unknown dungeon: ${id}`)
  return definition
}

/** Faction of the dungeon boss; enemy traits are active only for it. */
export function dungeonBossFaction(
  definition: DungeonDefinition,
  cards: readonly Card[] = loadCards(),
): Faction | null {
  const boss = cards.find((card) => card.id === definition.boss.cardId)
  return boss?.faction ?? null
}

/** Uses the stored id, and falls back to the first config for older saves. */
export function runDungeon(run: MetaRun): DungeonDefinition {
  if (run.dungeonId !== undefined) return dungeonDefinition(run.dungeonId)
  return loadDungeonDefinitions()[0]
}

/** One campaign trophy slot: which dungeon drops which artifact. */
export interface GoalSlot {
  dungeonId: string
  dungeonName: string
  artifactId: ArtifactId
  owned: boolean
}

/** Signature artifact of a dungeon, or null for an unknown/older id. */
export function dungeonArtifactId(dungeonId: string): ArtifactId | null {
  const index = loadDungeonDefinitions().findIndex((entry) => entry.id === dungeonId)
  const key = DUNGEON_ARTIFACT_KEYS[index]
  if (!key) return null

  const artifact = balance.dungeonArtifacts[key]
  return (ARTIFACT_IDS as readonly string[]).includes(artifact)
    ? (artifact as ArtifactId)
    : null
}

/** Three trophy slots in dungeon order, each marked as collected or not. */
export function goalSlots(state: MetaState): GoalSlot[] {
  const owned = new Set(state.artifactsOwned ?? [])

  return loadDungeonDefinitions()
    .map((definition) => {
      const artifactId = dungeonArtifactId(definition.id)
      if (!artifactId) return null
      return {
        dungeonId: definition.id,
        dungeonName: definition.name,
        artifactId,
        owned: owned.has(artifactId),
      }
    })
    .filter((slot): slot is GoalSlot => slot !== null)
}

/**
 * Adds the dungeon's signature artifact to the permanent collection. Repeated
 * boss kills never duplicate a trophy. The third unique trophy arms the
 * one-shot campaign victory screen.
 */
export function awardDungeonArtifact(
  state: MetaState,
  dungeonId: string,
): ArtifactId | null {
  const artifactId = dungeonArtifactId(dungeonId)
  const owned = state.artifactsOwned ?? (state.artifactsOwned = [])
  if (!artifactId || owned.includes(artifactId)) return null

  owned.push(artifactId)

  if (goalSlots(state).filter((slot) => slot.owned).length >= balance.goalTarget) {
    state.campaignWon = true
  }

  return artifactId
}

/** Enemy config for the current round; null after the boss round. */
export function enemyAt(
  definition: DungeonDefinition,
  round: number,
): DungeonEnemyConfig | null {
  if (round === balance.dungeon.bossRound) return definition.boss
  if (round < 1 || round > balance.dungeon.rounds) return null
  return definition.rounds[round - 1]
}

export function enemyCombatant(
  enemy: DungeonEnemyConfig,
  cards: readonly Card[] = loadCards(),
): Combatant {
  const card = cards.find((entry) => entry.id === enemy.cardId)
  if (!card) throw new Error(`unknown enemy card: ${enemy.cardId}`)

  const stats = card.levels[enemy.level - 1]
  if (!stats) throw new Error(`enemy level out of range: ${enemy.cardId}#${enemy.level}`)

  return {
    cardId: card.id,
    faction: card.faction,
    cls: card.cls,
    atk: stats.atk,
    maxHp: stats.hp,
    hp: stats.hp,
    dmg: stats.dmg,
    speed: stats.speed,
    level: enemy.level,
  }
}

export function startRun(
  squadInstances: readonly RunCard[],
  dungeonId: string,
  options: StartRunOptions = {},
): MetaRun {
  const definition = dungeonDefinition(dungeonId)
  const dungeon = createDungeon([...squadInstances], {
    seed: options.seed ?? definition.seed,
    artifacts: options.artifacts ?? [],
    playerTraits: options.playerTraits,
    bossFaction: dungeonBossFaction(definition),
  })

  return createMetaRun(dungeon, 'dungeon', definition.id)
}

export type GraphRun = MetaRun & GraphRunState

/** True when the saved dungeon run owns a DUN-02 graph snapshot. */
export function isGraphRun(run: MetaRun): run is GraphRun {
  return (
    run.graph !== undefined &&
    run.currentNode !== undefined &&
    run.visited !== undefined &&
    run.ledger !== undefined
  )
}

/**
 * Starts a DUN-02 node-map run. The graph is generated from the run seed and
 * serialized into the run snapshot together with the entrance, visited list
 * and an empty ledger.
 */
export function startGraphRun(
  squadInstances: readonly RunCard[],
  dungeonId: string,
  options: StartRunOptions = {},
): MetaRun {
  const definitions = loadDungeonDefinitions()
  const definition = dungeonDefinition(dungeonId)
  const index = definitions.findIndex((entry) => entry.id === dungeonId)
  const density =
    balance.nodeMap.density[index] ?? balance.nodeMap.density[0]

  if (!density) throw new Error('node-map: no density configured')

  const cards = loadCards()
  const seed = options.seed ?? definition.seed
  // Mix the dungeon order into the graph seed so two runs with the same
  // custom seed still get different maps for different dungeons.
  const graphSeed = seed + index
  const graph = generateDungeonGraph({
    seed: graphSeed,
    density,
    enemies: definition.rounds.map((enemy) => enemyCombatant(enemy, cards)),
    boss: enemyCombatant(definition.boss, cards),
  })

  const dungeon = createDungeon([...squadInstances], {
    seed,
    artifacts: options.artifacts ?? [],
    playerTraits: options.playerTraits,
    bossFaction: dungeonBossFaction(definition, cards),
  })
  const entrance = graph.nodes.find((node) => node.type === 'entrance')
  if (!entrance) throw new Error('node-map: generated graph has no entrance')

  const run = createMetaRun(dungeon, 'dungeon', definition.id) as GraphRun
  const ledger: RunLedger = { gold: 0, stones: 0 }
  run.graph = graph
  run.currentNode = entrance.id
  run.visited = [entrance.id]
  run.failedNodes = []
  run.ledger = ledger
  run.round = 1
  run.dungeon.round = 1

  return run
}

/** Deterministic gold for one won round, from `dungeonGoldPerRound`. */
export function roundGold(seed: number, round: number): number {
  const [min, max] = balance.economy.dungeonGoldPerRound
  const roll = mulberry32(seed + round)()
  return min + Math.floor(roll * (max - min + 1))
}

/** Extra gold paid on top of the round roll when the boss is defeated. */
export function roundGoldBonus(round: number): number {
  return round === balance.dungeon.bossRound ? balance.economy.bossGoldBonus : 0
}

/** Stones awarded by a won round: milestone rounds and the boss bonus. */
export function roundStones(round: number): number {
  const milestone = balance.economy.dungeonStoneRounds.includes(round)
    ? balance.economy.stonePerMilestone
    : 0
  const boss =
    round === balance.dungeon.bossRound ? balance.economy.bossStoneBonus : 0
  return milestone + boss
}

export function goldEarned(run: MetaRun): number {
  return run.dungeon.results.reduce(
    (total, result) =>
      result.winner === 'player'
        ? total + roundGold(run.dungeon.seed, result.round) + roundGoldBonus(result.round)
        : total,
    0,
  )
}

export function stonesEarned(run: MetaRun, outcome: RunOutcome): number {
  if (outcome === 'failed') return 0

  const milestones = run.dungeon.results.reduce(
    (total, result) =>
      result.winner === 'player' &&
      balance.economy.dungeonStoneRounds.includes(result.round)
        ? total + balance.economy.stonePerMilestone
        : total,
    0,
  )
  return outcome === 'cleared'
    ? milestones + balance.economy.bossStoneBonus
    : milestones
}

/**
 * The boss is the only victory condition. A run that finished without killing
 * the boss is treated as failed, even if some cards technically survived.
 */
export function runOutcome(run: MetaRun): RunOutcome | null {
  // The node-map layer owns its own failure test: a wipe or a boss node with
  // no living boss card. Victory is resolved immediately by the map scene.
  if (isGraphRun(run)) return graphOutcome(run)

  const cleared = run.dungeon.results.some(
    (result) =>
      result.round === balance.dungeon.bossRound && result.winner === 'player',
  )
  if (cleared) return 'cleared'

  const allEliminated = run.dungeon.cards.every((card) =>
    run.dungeon.eliminated.includes(card.cardId),
  )
  if (allEliminated) return 'failed'
  if (run.dungeon.finished) return 'failed'

  // A resumed run can already be stuck without `finished` being set (for
  // example an old snapshot where every regular died while the boss is still
  // locked). Treat a round with no deployable card as a failure immediately,
  // before the player ever reaches the picker.
  if (isStuck(run.dungeon)) return 'failed'

  return null
}

export function canEvacuate(run: MetaRun): boolean {
  if (runOutcome(run) !== null) return false
  if (isGraphRun(run)) return canEvacuateFrom(run)
  return run.dungeon.results.some(
    (result) => result.round >= balance.dungeon.evacuateAfterRound,
  )
}

/**
 * Collapses instance stats (`cardId#slot`) into collection card ids so outcome
 * XP applies once per owned card even when a squad repeats a card.
 */
export function runStatsByCard(
  dungeon: DungeonState,
): Record<string, RunCardStats> {
  const merged: Record<string, RunCardStats> = {}

  for (const stats of Object.values(dungeon.stats)) {
    const cardId = baseCardId(stats.cardId)
    const target = merged[cardId] ?? createCardStats(cardId)
    mergeStats(target, stats)
    merged[cardId] = target
  }

  return merged
}

/**
 * Applies outcome rewards and XP to the meta state. Gold and stones earned by
 * the run are discarded on failure; on success they are committed once.
 */
export function resolveRun(
  state: MetaState,
  run: MetaRun,
  outcome: RunOutcome,
): RunResolution {
  const graphRun = isGraphRun(run)
  const gold =
    outcome === 'failed'
      ? 0
      : graphRun
        ? run.ledger.gold
        : goldEarned(run)
  const stones =
    outcome === 'failed'
      ? 0
      : graphRun
        ? run.ledger.stones
        : stonesEarned(run, outcome)
  const xp = applyRunXp(state.owned, runStatsByCard(run.dungeon), outcome)

  state.gold += gold
  state.stones += stones
  state.run = null

  // The boss trophy is granted only on a full clear; evacuation stops at
  // round 9 and must not drop it.
  if (outcome === 'cleared') {
    const dungeonId = run.dungeonId ?? loadDungeonDefinitions()[0]?.id
    if (dungeonId) awardDungeonArtifact(state, dungeonId)
  }

  // A successful run refreshes the shop; a failed run keeps the old stock.
  if (outcome !== 'failed') restockShop(state)

  return {
    outcome,
    round: graphRun ? run.round : run.dungeon.round,
    gold,
    stones,
    xp,
  }
}

/**
 * Resolves a round through `MetaStore`, so the snapshot is autosaved. Pass a
 * `prepared` round when the view animated the combat and wants to commit that
 * exact result instead of re-running it.
 */
export function playMetaDungeonRound(
  store: MetaStore,
  run: MetaRun,
  cardId: string,
  enemy: Combatant,
  prepared?: PreparedDungeonRound,
): DungeonRoundResult {
  const result = prepared
    ? finishDungeonRound(run.dungeon, prepared)
    : playDungeonRound(run.dungeon, cardId, enemy)
  run.round = run.dungeon.round
  run.seed = run.dungeon.seed
  store.recordRound(run)
  return result
}

/** Resolves the run and autosaves the decision in one step. */
export function finishRun(
  store: MetaStore,
  run: MetaRun,
  outcome: RunOutcome,
): RunResolution {
  const resolution = resolveRun(store.state, run, outcome)
  store.save()
  return resolution
}
