import { applyPostRound } from './artifacts.ts'
import { balance, type DiceSplitWeights } from './balance.ts'
import {
  combatSpeed,
  type Combatant,
  type CombatEvent,
  type CombatState,
  type Side,
} from './combat.ts'
import {
  createDiceCombat,
  type DiceCombatState,
} from './diceCombat.ts'
import {
  enemyTraitsFor,
  playerTraitsFor,
  type DungeonRoundResult,
  type DungeonState,
} from './dungeon.ts'
import { percentOf } from './percent.ts'
import { mulberry32 } from './rng.ts'
import {
  applyDiceCombatToStats,
  createCardStats,
  mergeStats,
  type RunCard,
} from './runStats.ts'

/**
 * Node-map run layer (DUN-02). It replaces the linear round counter with a
 * seeded graph while reusing the existing duel core, HP carryover, rotation,
 * traits, artifacts and per-card stats.
 */
export type GraphNodeType =
  | 'entrance'
  | 'enemy'
  | 'trap'
  | 'chest'
  | 'boss'
  | 'exit'

export interface GraphNode {
  id: string
  column: number
  type: GraphNodeType
  /** Enemy snapshot for enemy and boss nodes. */
  enemy?: Combatant
  /** Seeded trap strength (7..10); only trap nodes have it. */
  trapInit?: number
}

export interface GraphEdge {
  from: string
  to: string
}

export interface DungeonGraph {
  seed: number
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/** Run loot. It is committed to the meta save only on success. */
export interface RunLedger {
  gold: number
  stones: number
}

/** Structural shape of a persisted node-map run. */
export interface GraphRunState {
  seed: number
  round: number
  dungeon: DungeonState
  graph: DungeonGraph
  currentNode: string
  visited: string[]
  /** Nodes whose event was lost; they stay closed for the rest of the run. */
  failedNodes: string[]
  ledger: RunLedger
  dungeonId?: string
  /** In-progress dice duel, persisted so a reload resumes the same round. */
  pendingDuel?: PreparedGraphDuel
}

export interface GraphGenerationOptions {
  seed: number
  density: { min: number; max: number }
  enemies: Combatant[]
  boss: Combatant
}

export interface PreparedGraphDuel {
  node: GraphNode
  cardId: string
  card: RunCard
  enemy: Combatant
  hpBefore: number
  dice: DiceCombatState
}

export interface GraphDuelResult {
  nodeId: string
  cardId: string
  enemyCardId: string
  winner: Side
  gold: number
  stones: number
  result: DungeonRoundResult
}

export interface TrapResult {
  nodeId: string
  cardId: string
  chance: number
  damage: number
  hit: boolean
  hpAfter: number
  died: boolean
}

const config = balance.nodeMap

function randomInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1))
}

function pick<T>(rng: () => number, values: readonly T[]): T {
  const value = values[randomInt(rng, 0, values.length - 1)]
  if (value === undefined) throw new Error('node-map: empty random pool')
  return value
}

function nodeId(column: number, index: number): string {
  return `n${column}-${index}`
}

/**
 * Generates the 11-column graph from the ticket rules. Every random draw is
 * seeded, so the same dungeon seed always produces the same map.
 *
 * Normal columns pick their node count from the dungeon density. Forward
 * coverage is added first, then allowed +2 skips fill any still-unreached
 * nodes, and finally random extra edges are spread until each source has
 * 1..3 outgoing edges. The single entrance is allowed to fan out past the
 * normal cap when the first random column is wider than three nodes; otherwise
 * those nodes would be unreachable, which the graph rules forbid.
 */
export function generateDungeonGraph(options: GraphGenerationOptions): DungeonGraph {
  const rng = mulberry32(options.seed)
  const columns: GraphNode[][] = []
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  const edgeKeys = new Set<string>()
  const outgoing = new Map<string, number>()

  const addNode = (node: GraphNode): void => {
    nodes.push(node)
    const column = columns[node.column] ?? []
    column.push(node)
    columns[node.column] = column
    outgoing.set(node.id, 0)
  }

  const addEdge = (from: string, to: string, force = false): boolean => {
    const key = `${from}->${to}`
    if (edgeKeys.has(key)) return false
    const count = outgoing.get(from) ?? 0
    if (!force && count >= config.maxOutgoing) return false

    edges.push({ from, to })
    edgeKeys.add(key)
    outgoing.set(from, count + 1)
    return true
  }

  const hasIncoming = (targetId: string): boolean =>
    edges.some((edge) => edge.to === targetId)

  const enemies = options.enemies
  if (enemies.length === 0) throw new Error('node-map: enemy pool is empty')

  const trapInit = (): number =>
    randomInt(
      rng,
      config.trapInit[0] ?? config.trapInit[1] ?? 0,
      config.trapInit[1] ?? config.trapInit[0] ?? 0,
    )

  for (let column = 0; column <= config.bossColumn; column += 1) {
    if (column === 0) {
      addNode({ id: nodeId(column, 0), column, type: 'entrance' })
      continue
    }

    if (column === config.chestColumn) {
      addNode({ id: nodeId(column, 0), column, type: 'chest' })
      continue
    }

    if (column === config.branchColumn) {
      const type: GraphNodeType =
        rng() < config.branchChestChance ? 'chest' : 'trap'
      addNode({
        id: nodeId(column, 0),
        column,
        type,
        ...(type === 'trap' ? { trapInit: trapInit() } : {}),
      })
      continue
    }

    if (column === config.bossColumn) {
      addNode({
        id: 'n10-boss',
        column,
        type: 'boss',
        enemy: { ...options.boss },
      })
      addNode({ id: 'n10-exit', column, type: 'exit' })
      continue
    }

    const count = randomInt(rng, options.density.min, options.density.max)
    for (let index = 0; index < count; index += 1) {
      const type: GraphNodeType = rng() < config.enemyShare ? 'enemy' : 'trap'
      addNode({
        id: nodeId(column, index),
        column,
        type,
        ...(type === 'enemy' ? { enemy: { ...pick(rng, enemies) } } : {}),
        ...(type === 'trap' ? { trapInit: trapInit() } : {}),
      })
    }
  }

  const cover = (sources: GraphNode[], targets: GraphNode[], force: boolean): void => {
    for (const target of targets) {
      if (hasIncoming(target.id)) continue

      const candidates = sources.filter(
        (source) => (outgoing.get(source.id) ?? 0) < config.maxOutgoing,
      )

      if (candidates.length === 0) {
        const fallback = sources[0]
        if (fallback && (force || fallback.type === 'entrance')) {
          addEdge(fallback.id, target.id, true)
        }
        continue
      }

      addEdge(pick(rng, candidates).id, target.id)
    }
  }

  // 1) Straight +1 coverage for every node.
  for (let column = 0; column < config.bossColumn; column += 1) {
    cover(columns[column] ?? [], columns[column + 1] ?? [], false)
  }

  // 2) Allowed +2 skip coverage (4→6, 6→8, 7→9). This is what keeps a wide
  //    column reachable when the single chest column before it has only three
  //    outgoing slots. Skipping over c9 is intentionally not allowed, so the
  //    chest/trap branch is always on the way to the boss/exit.
  for (const column of config.skipSources) {
    const targetColumn = column + config.skip
    if (targetColumn > config.bossColumn) continue
    cover(columns[column] ?? [], columns[targetColumn] ?? [], false)
  }

  // 3) A last straight pass connects the remaining targets. Only the entrance
  //    is forced past the normal cap; every other column has enough capacity.
  for (let column = 0; column < config.bossColumn; column += 1) {
    cover(columns[column] ?? [], columns[column + 1] ?? [], true)
  }

  // 4) Every non-final node needs at least one outgoing edge.
  for (let column = 0; column < config.bossColumn; column += 1) {
    const targets = columns[column + 1] ?? []
    for (const source of columns[column] ?? []) {
      if ((outgoing.get(source.id) ?? 0) > 0 || targets.length === 0) continue
      addEdge(source.id, pick(rng, targets).id)
    }
  }

  // 5) Random extras, including forward +2 where the rules allow it.
  for (let column = 0; column < config.bossColumn; column += 1) {
    const forward = columns[column + 1] ?? []
    const skipTargets =
      config.skipSources.includes(column) && column + config.skip <= config.bossColumn
        ? (columns[column + config.skip] ?? [])
        : []

    for (const source of columns[column] ?? []) {
      const desired = randomInt(rng, config.minOutgoing, config.maxOutgoing)
      while ((outgoing.get(source.id) ?? 0) < desired) {
        const useSkip = skipTargets.length > 0 && rng() < config.skipChance
        const pool = useSkip ? skipTargets : forward
        const candidates = pool.filter((target) => !edgeKeys.has(`${source.id}->${target.id}`))
        if (candidates.length === 0) break
        addEdge(source.id, pick(rng, candidates).id)
      }
    }
  }

  return { seed: options.seed, nodes, edges }
}

export function nodeById(graph: DungeonGraph, id: string): GraphNode {
  const node = graph.nodes.find((entry) => entry.id === id)
  if (!node) throw new Error(`node-map: unknown node ${id}`)
  return node
}

export function outgoingNodeIds(graph: DungeonGraph, nodeIdValue: string): string[] {
  return graph.edges
    .filter((edge) => edge.from === nodeIdValue)
    .map((edge) => edge.to)
}

export function availableNodeIds(run: GraphRunState): string[] {
  const failed = run.failedNodes ?? []
  const visited = new Set(run.visited)
  return outgoingNodeIds(run.graph, run.currentNode).filter(
    (id) => !failed.includes(id) && !visited.has(id),
  )
}

export function cardIsAlive(dungeon: DungeonState, cardId: string): boolean {
  const card = dungeon.cards.find((entry) => entry.cardId === cardId)
  return (
    card !== undefined &&
    card.hp > 0 &&
    !dungeon.eliminated.includes(cardId)
  )
}

function rotationAllows(dungeon: DungeonState, cardId: string): boolean {
  const entry = dungeon.rotation[cardId]
  if (!entry || entry.benchedAtRound === null) return true

  const benchedAt = entry.benchedAtRound
  const others = dungeon.cards.filter(
    (card) =>
      card.cardId !== cardId &&
      !card.isBoss &&
      cardIsAlive(dungeon, card.cardId),
  )

  return others.every((card) => {
    const other = dungeon.rotation[card.cardId]
    return (
      other !== undefined &&
      other.lastFoughtRound !== null &&
      other.lastFoughtRound > benchedAt
    )
  })
}

/** Living regular cards that are not resting after a previous duel. */
export function enemyCardIds(run: GraphRunState): string[] {
  return run.dungeon.cards
    .filter(
      (card) =>
        !card.isBoss &&
        cardIsAlive(run.dungeon, card.cardId) &&
        rotationAllows(run.dungeon, card.cardId),
    )
    .map((card) => card.cardId)
}

/** Any living non-boss card, including resting or already-used ones. */
export function trapCardIds(run: GraphRunState): string[] {
  return run.dungeon.cards
    .filter(
      (card) => !card.isBoss && cardIsAlive(run.dungeon, card.cardId),
    )
    .map((card) => card.cardId)
}

/** Only a living boss card may enter the boss node. */
export function bossCardIds(run: GraphRunState): string[] {
  return run.dungeon.cards
    .filter((card) => card.isBoss && cardIsAlive(run.dungeon, card.cardId))
    .map((card) => card.cardId)
}

export function eligibleCardIds(run: GraphRunState, node: GraphNode): string[] {
  if (node.type === 'enemy') return enemyCardIds(run)
  if (node.type === 'trap') return trapCardIds(run)
  if (node.type === 'boss') return bossCardIds(run)
  return []
}

export function trapChance(node: GraphNode, card: RunCard): number {
  if (node.trapInit === undefined) return 0
  const excess = Math.max(0, node.trapInit - combatSpeed(card))
  return percentOf(excess, config.trapChancePerPointPercent)
}

export function trapDamage(node: GraphNode, card: RunCard): number {
  return Math.floor(
    percentOf(card.maxHp, node.column * config.trapDamagePercentPerColumn),
  )
}

/**
 * Rolls one trap against the chosen card. The roll is seeded by the run, the
 * current step and the column so the same decision is reproducible.
 */
export function resolveTrap(
  run: GraphRunState,
  node: GraphNode,
  cardId: string,
): TrapResult {
  const card = run.dungeon.cards.find((entry) => entry.cardId === cardId)
  if (!card) throw new Error(`node-map: unknown trap card ${cardId}`)
  if (card.isBoss) throw new Error('node-map: boss cards cannot spring traps')
  if (!cardIsAlive(run.dungeon, cardId)) {
    throw new Error(`node-map: trap card is dead ${cardId}`)
  }

  const chance = trapChance(node, card)
  const damage = trapDamage(node, card)
  const rng = mulberry32(run.seed + run.round + node.column)
  const hit = rng() < chance
  const applied = hit ? Math.min(damage, card.hp) : 0

  card.hp -= applied
  const stats = run.dungeon.stats[cardId]
  if (stats) stats.damageTaken += applied

  const died = card.hp <= 0
  if (died) {
    card.hp = 0
    if (!run.dungeon.eliminated.includes(cardId)) {
      run.dungeon.eliminated.push(cardId)
    }
    if (run.dungeon.activeCardId === cardId) {
      run.dungeon.activeCardId = null
    }
    if (stats) stats.died = true
  }

  return {
    nodeId: node.id,
    cardId,
    chance,
    damage,
    hit,
    hpAfter: card.hp,
    died,
  }
}

/** Chest nodes never need a card. */
export function openChest(run: GraphRunState): { gold: number; stones: number } {
  run.ledger.gold += balance.economy.chestGold
  run.ledger.stones += balance.economy.chestStone
  return {
    gold: balance.economy.chestGold,
    stones: balance.economy.chestStone,
  }
}

/** Deterministic gold for one won regular duel. */
export function battleGold(seed: number, step: number): number {
  const [min, max] = balance.economy.dungeonGoldPerRound
  const roll = mulberry32(seed + step)()
  return min + Math.floor(roll * (max - min + 1))
}

export function prepareGraphDuel(
  run: GraphRunState,
  node: GraphNode,
  cardId: string,
): PreparedGraphDuel {
  if (node.type !== 'enemy' && node.type !== 'boss') {
    throw new Error(`node-map: node ${node.id} is not a duel`)
  }
  if (!node.enemy) throw new Error(`node-map: node ${node.id} has no enemy`)

  const card = run.dungeon.cards.find((entry) => entry.cardId === cardId)
  if (!card) throw new Error(`node-map: unknown duel card ${cardId}`)
  if (!cardIsAlive(run.dungeon, cardId)) {
    throw new Error(`node-map: duel card is dead ${cardId}`)
  }
  if (node.type === 'boss' && !card.isBoss) {
    throw new Error('node-map: only a boss card can enter the boss node')
  }
  if (node.type === 'enemy' && card.isBoss) {
    throw new Error('node-map: boss cards cannot fight regular nodes')
  }
  if (node.type === 'enemy' && !rotationAllows(run.dungeon, cardId)) {
    throw new Error(`node-map: card is resting ${cardId}`)
  }

  const enemy: Combatant = { ...node.enemy, hp: node.enemy.maxHp }
  const weightsByDungeon: Record<string, DiceSplitWeights> | undefined =
    balance.dice.enemySplitWeightsByDungeon
  const dungeonWeights = run.dungeonId ? weightsByDungeon?.[run.dungeonId] : undefined
  const dice = createDiceCombat(card, enemy, {
    seed: run.dungeon.seed + run.round,
    playerTraits: playerTraitsFor(run.dungeon, card),
    enemyTraits: enemyTraitsFor(run.dungeon, enemy),
    playerArtifacts: run.dungeon.artifacts,
    enemySplitWeights: dungeonWeights,
  })

  return {
    node,
    cardId,
    card,
    enemy,
    hpBefore: card.hp,
    dice,
  }
}

/**
 * Wraps the dice transcript in the legacy `CombatState` shape stored in
 * `DungeonRoundResult`; saves keep validating and tournament code is untouched.
 */
function diceToCombatState(dice: DiceCombatState): CombatState {
  const events: CombatEvent[] = []
  for (const event of dice.events) {
    if (event.type === 'hit' || event.type === 'riposte') {
      events.push({
        type: 'hit',
        src: event.src,
        dst: event.dst,
        dmg: event.dmg,
        eff: event.eff,
        evade: false,
        crit: false,
      })
    } else if (event.type === 'thorns') {
      events.push({
        type: 'thorns',
        src: event.src,
        dst: event.dst,
        dmg: event.dmg,
        eff: event.eff,
      })
    } else if (event.type === 'revive') {
      events.push({ type: 'revive', side: event.side, hp: event.hp })
    } else if (event.type === 'death') {
      events.push({ type: 'death', side: event.side })
    } else if (event.type === 'suppress') {
      events.push({ type: 'suppress', side: event.side, faction: event.faction })
    } else if (event.type === 'steal') {
      events.push({
        type: 'steal',
        to: event.to,
        from: event.from,
        hp: event.hp,
        atk: event.atk,
      })
    }
  }
  events.unshift({ type: 'combatStart' })

  return {
    seed: dice.seed,
    rngSeed: dice.rngSeed,
    tick: dice.round,
    turn: dice.initiative.first,
    player: { ...dice.player },
    enemy: { ...dice.enemy },
    traits: {
      player: [...dice.traits.player],
      enemy: [...dice.traits.enemy],
    },
    artifacts: {
      player: [...dice.artifacts.player],
      enemy: [...dice.artifacts.enemy],
    },
    revived: { ...dice.revived },
    dead: { ...dice.dead },
    stats: {
      player: { ...dice.stats.player },
      enemy: { ...dice.stats.enemy },
    },
    events,
    winner: dice.winner,
  }
}

/** Commits a prepared duel exactly once and applies its rewards. */
export function commitGraphDuel(
  run: GraphRunState,
  prepared: PreparedGraphDuel,
): GraphDuelResult {
  const { node, cardId, card, enemy, hpBefore, dice } = prepared
  const step = run.round
  const previous = run.dungeon.activeCardId

  if (previous !== null && previous !== cardId) {
    const entry = run.dungeon.rotation[previous]
    if (entry) entry.benchedAtRound = step - 1
  }

  const rotation = run.dungeon.rotation[cardId]
  if (rotation) {
    rotation.benchedAtRound = null
    rotation.lastFoughtRound = step
  }

  const winner: Side = dice.winner ?? 'enemy'
  const cardDied = dice.player.hp <= 0

  const roundStats = createCardStats(cardId)
  applyDiceCombatToStats(roundStats, dice, 'player', cardDied)
  mergeStats(run.dungeon.stats[cardId]!, roundStats)

  let healed = 0
  if (cardDied) {
    card.hp = 0
    if (!run.dungeon.eliminated.includes(cardId)) {
      run.dungeon.eliminated.push(cardId)
    }
    run.dungeon.activeCardId = null
  } else {
    card.hp = Math.min(dice.player.hp, card.maxHp)
    run.dungeon.activeCardId = cardId
    healed = applyPostRound(card, run.dungeon.artifacts)
  }

  const result: DungeonRoundResult = {
    round: step,
    cardId,
    enemyCardId: enemy.cardId,
    winner,
    hpBefore,
    hpAfter: card.hp,
    healed,
    stats: roundStats,
    combat: diceToCombatState(dice),
  }
  run.dungeon.results.push(result)
  // A completed duel no longer needs its resume snapshot.
  delete run.pendingDuel

  let gold = 0
  let stones = 0
  if (winner === 'player') {
    if (node.type === 'boss') {
      gold = balance.economy.bossGoldBonus
      stones = balance.economy.bossStoneBonus
    } else {
      gold = battleGold(run.seed, step)
    }
    run.ledger.gold += gold
    run.ledger.stones += stones
  }

  run.dungeon.finished =
    winner === 'player' && node.type === 'boss'
      ? true
      : run.dungeon.cards.every((entry) =>
          run.dungeon.eliminated.includes(entry.cardId),
        )

  return {
    nodeId: node.id,
    cardId,
    enemyCardId: enemy.cardId,
    winner,
    gold,
    stones,
    result,
  }
}

/** Moves the run to a resolved node and advances the rotation/step counter. */
export function advanceTo(run: GraphRunState, nodeIdValue: string): void {
  if (!availableNodeIds(run).includes(nodeIdValue)) {
    throw new Error(`node-map: node ${nodeIdValue} is not reachable from ${run.currentNode}`)
  }

  run.currentNode = nodeIdValue
  if (!run.visited.includes(nodeIdValue)) run.visited.push(nodeIdValue)
  run.round += 1
  run.dungeon.round = run.round
}

/**
 * Closes a lost event node without moving the player. The current node stays
 * the same, so the next decision is made from its remaining outgoing edges.
 * A failed attempt still consumes a step, which keeps the combat rotation's
 * "everyone else has fought" comparison meaningful.
 */
export function markNodeFailed(run: GraphRunState, nodeIdValue: string): void {
  if (!outgoingNodeIds(run.graph, run.currentNode).includes(nodeIdValue)) {
    throw new Error(`node-map: node ${nodeIdValue} is not an outgoing edge`)
  }

  if (run.failedNodes === undefined) run.failedNodes = []
  if (!run.failedNodes.includes(nodeIdValue)) run.failedNodes.push(nodeIdValue)
  run.round += 1
  run.dungeon.round = run.round
}

/** The squad is considered wiped when the last path is exhausted. */
export function wipeGraphSquad(run: GraphRunState): void {
  for (const card of run.dungeon.cards) {
    card.hp = 0
    if (!run.dungeon.eliminated.includes(card.cardId)) {
      run.dungeon.eliminated.push(card.cardId)
    }
    const stats = run.dungeon.stats[card.cardId]
    if (stats) stats.died = true
  }
  run.dungeon.activeCardId = null
  run.dungeon.finished = true
}

/** Node-map failure: a wiped squad, a blocked boss, or no remaining paths. */
export function graphOutcome(run: GraphRunState): 'failed' | null {
  const anyAlive = run.dungeon.cards.some((card) =>
    cardIsAlive(run.dungeon, card.cardId),
  )
  if (!anyAlive) return 'failed'

  const current = nodeById(run.graph, run.currentNode)
  if (current.type === 'boss' && bossCardIds(run).length === 0) return 'failed'
  if (
    current.type !== 'boss' &&
    current.type !== 'exit' &&
    availableNodeIds(run).length === 0
  ) {
    return 'failed'
  }

  return null
}

/** Evacuation is available once the run has reached the branch column. */
export function canEvacuateFrom(run: GraphRunState): boolean {
  const current = nodeById(run.graph, run.currentNode)
  return current.column >= config.branchColumn
}
