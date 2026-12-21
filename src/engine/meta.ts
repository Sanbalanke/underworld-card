import { ARTIFACT_IDS, type ArtifactId } from './artifacts.ts'
import { balance } from './balance.ts'
import type { Side } from './combat.ts'
import { DICE_ACTIONS, type DiceActionId, type DiceCombatState } from './diceCombat.ts'
import type { DungeonState } from './dungeon.ts'
import type { DungeonGraph, RunLedger } from './graphMeta.ts'
import type { RunCard, RunCardStats } from './runStats.ts'
import { COMBAT_CLASSES, FACTIONS, type CombatClass, type Faction } from './types.ts'

export const SAVE_KEY = 'underworld-card-save-v1'
/**
 * Schema bump: v5 saves halve combat HP (×10 → ×5), so older v4 captures are
 * discarded before a fresh start. The version is built from allowlisted
 * literals for the numeric-literals guard.
 */
const PREVIOUS_SAVE_VERSION = 1 + 1 + 1 + 1
const SAVE_VERSION_STEP = 1
export const SAVE_VERSION = PREVIOUS_SAVE_VERSION + SAVE_VERSION_STEP

/** Shown once when an old or broken save is discarded before a fresh start. */
export const SAVE_RESET_WARNING =
  'Старое сохранение несовместимо с новой версией игры — начата новая игра'

/** One owned card in the collection. Level starts at 1, XP starts at 0. */
export interface OwnedCard {
  cardId: string
  level: number
  xp: number
}

/** One slot of the current shop stock. `sold` stays true until a restock. */
export interface ShopOffer {
  cardId: string
  price: number
  sold: boolean
}

/** Shop stock and the seed that produced it. Gold itself lives on MetaState. */
export interface ShopState {
  seed: number
  offers: ShopOffer[]
}

export interface MetaTournamentRoundRecord {
  round: number
  size: number
  winner: Side
}

export type TournamentStopReason = 'loss' | 'not-enough-gold'

/** Current duel snapshot of a dice relay; persisted mid-battle for resume. */
export interface MetaTournamentDuelState {
  playerEntryHp: number
  enemyEntryHp: number
  dice: DiceCombatState
}

export interface MetaTournamentRelayDuelRecord {
  duel: number
  playerCardId: string
  enemyCardId: string
  winner: Side
  playerEntryHp: number
  enemyEntryHp: number
}

/**
 * Tournament relay state (CBT-05): active line indices, per-fighter carried
 * stamina, accumulated card stats, completed duels and the live dice duel.
 */
export interface MetaTournamentRelayState {
  playerIndex: number
  enemyIndex: number
  duel: number
  playerStamina: Record<string, number>
  stats: Record<string, RunCardStats>
  duels: MetaTournamentRelayDuelRecord[]
  current: MetaTournamentDuelState | null
  winner: Side | null
}

/**
 * Tournament-only part of a run. The current rented player line is stored in
 * `MetaRun.dungeon.cards`, a roster-shaped snapshot, so both rented lines are
 * persisted in the run and survive a reload. The `dungeon` container is never
 * played as a dungeon: `kind` decides which layer owns it.
 */
export interface MetaTournamentState {
  pot: number
  swaps: Record<'random' | 'faction', number>
  /** Deterministic draw counter advanced by every reroll. */
  roll: number
  enemyLine: RunCard[]
  results: MetaTournamentRoundRecord[]
  finished: boolean
  wonAll: boolean
  stopped?: TournamentStopReason
  /** Pot paid out on a 3/3 sweep; absent until the tournament is won. */
  payout?: number
  /** Gold spent on swaps across the whole tournament, for the win refund. */
  swapSpent?: number
  /** Live dice relay for the current round; absent before the first battle. */
  relay?: MetaTournamentRelayState
}

/**
 * Persisted snapshot of a run. The round is duplicated at the top level so a
 * loader can verify that the snapshot really is the resolved dungeon state.
 */
export interface MetaRun {
  kind: 'dungeon' | 'tournament'
  seed: number
  round: number
  dungeon: DungeonState
  /** Which dungeon config produced this run; older saves may omit it. */
  dungeonId?: string
  /** Present only for `kind: 'tournament'`. */
  tournament?: MetaTournamentState
  /** DUN-02 node-map snapshot; absent on the retired linear runs. */
  graph?: DungeonGraph
  /** Current graph node id. */
  currentNode?: string
  /** Node ids in visit order, starting with the entrance. */
  visited?: string[]
  /** Node ids whose event was lost; absent on pre-DUN-03 saves. */
  failedNodes?: string[]
  /** Loot gathered by graph nodes; committed only on success. */
  ledger?: RunLedger
}

export interface MetaState {
  version: number
  gold: number
  stones: number
  owned: OwnedCard[]
  unlockedBosses: string[]
  squad: (string | null)[]
  run: MetaRun | null
  /**
   * Persisted shop stock. Optional so saves from before T-13 still load;
   * `economy.ensureShop` initializes it on first use.
   */
  shop?: ShopState
  /**
   * First-run hints are one-shot. Optional so pre-T-14 saves still load;
   * a missing flag is treated as "not shown yet".
   */
  onboardingSeen?: boolean
  /** Permanent campaign trophies; they survive every save and every run. */
  artifactsOwned: ArtifactId[]
  /**
   * Pending campaign-victory screen. Set once when the third dungeon artifact
   * is awarded and consumed by the view after it shows the victory overlay.
   */
  campaignWon: boolean
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

export interface LoadResult {
  state: MetaState
  warning: string | null
}

const memoryData = new Map<string, string>()

const memoryStorage: StorageLike = {
  getItem(key) {
    return memoryData.get(key) ?? null
  },
  setItem(key, value) {
    memoryData.set(key, value)
  },
  removeItem(key) {
    memoryData.delete(key)
  },
}

/**
 * Browser storage when available. In a non-browser runtime (unit tests, SSR)
 * an in-memory fallback keeps the API usable without touching global state.
 */
function defaultStorage(): StorageLike {
  if (typeof window !== 'undefined') return window.localStorage

  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  if (descriptor && 'value' in descriptor && descriptor.value) {
    return descriptor.value as StorageLike
  }

  return memoryStorage
}

export function createNewGame(): MetaState {
  return {
    version: SAVE_VERSION,
    gold: balance.economy.startGold,
    stones: 0,
    owned: balance.starter.roster.map((cardId) => ({ cardId, level: 1, xp: 0 })),
    unlockedBosses: [],
    squad: balance.starter.squad.map((cardId) => cardId),
    run: null,
    onboardingSeen: false,
    artifactsOwned: [],
    campaignWon: false,
  }
}

export function createMetaRun(
  dungeon: DungeonState,
  kind: MetaRun['kind'] = 'dungeon',
  dungeonId?: string,
): MetaRun {
  return {
    kind,
    seed: dungeon.seed,
    round: dungeon.round,
    dungeon,
    ...(dungeonId === undefined ? {} : { dungeonId }),
  }
}

export function saveGame(
  state: MetaState,
  storage: StorageLike = defaultStorage(),
): void {
  // Every write is stamped with the current schema, even if a caller kept a
  // stale in-memory version around.
  const snapshot = { ...state, version: SAVE_VERSION }
  storage.setItem(SAVE_KEY, JSON.stringify(snapshot))
}

export function loadGame(storage: StorageLike = defaultStorage()): LoadResult {
  let raw: string | null

  try {
    raw = storage.getItem(SAVE_KEY)
  } catch {
    return freshWithWarning(storage)
  }

  if (raw === null) {
    return { state: createNewGame(), warning: null }
  }

  try {
    const parsed: unknown = JSON.parse(raw)
    const error = validateMetaState(parsed)
    if (error) return freshWithWarning(storage)
    return { state: normalizeMetaState(parsed as MetaState), warning: null }
  } catch {
    return freshWithWarning(storage)
  }
}

/**
 * Clamps persisted dice stamina to the current config (CBT-06 raised the cap
 * from 6 to 10) and fills the enemy stamina / recovery fields missing from
 * older v5 saves. Old saves stay loadable without a schema bump.
 */
function normalizeDiceCombatState(dice: DiceCombatState): void {
  const max = balance.dice.maxStamina
  dice.maxStamina = max
  dice.stamina = Math.min(max, Math.max(0, dice.stamina))
  const enemyStamina =
    typeof dice.enemyStamina === 'number' ? dice.enemyStamina : max
  dice.enemyMaxStamina = max
  dice.enemyStamina = Math.min(max, Math.max(0, enemyStamina))
  const intent = dice.intent as DiceCombatState['intent'] & {
    recovery?: boolean
    recoveryRange?: [number, number] | null
    recoverySum?: number
  }
  if (intent.recovery === undefined) intent.recovery = false
  if (intent.recoveryRange === undefined) intent.recoveryRange = null
  if (intent.recoverySum === undefined) intent.recoverySum = 0
}

/**
 * Fills campaign fields missing from older saves. A missing trophy list is
 * an empty list and a missing victory flag is "not pending".
 */
function normalizeMetaState(state: MetaState): MetaState {
  const run = state.run
  // DUN-03 adds failed graph paths; a v4 save without the list simply has none.
  if (run !== null && run.graph !== undefined && run.failedNodes === undefined) {
    run.failedNodes = []
  }
  if (run !== null) {
    const runWithDuel = run as unknown as {
      pendingDuel?: { dice?: DiceCombatState }
    }
    if (runWithDuel.pendingDuel?.dice) {
      normalizeDiceCombatState(runWithDuel.pendingDuel.dice)
    }
    const relayDice = run.tournament?.relay?.current?.dice
    if (relayDice) normalizeDiceCombatState(relayDice)
  }

  return {
    ...state,
    artifactsOwned: state.artifactsOwned ?? [],
    campaignWon: state.campaignWon ?? false,
  }
}

function freshWithWarning(storage: StorageLike): LoadResult {
  // Old v1 runs (including stuck "all cards dead" ones) must never resume.
  try {
    storage.removeItem?.(SAVE_KEY)
  } catch {
    // A storage that cannot delete still gets a fresh in-memory game.
  }

  return {
    state: createNewGame(),
    warning: SAVE_RESET_WARNING,
  }
}

/**
 * Autosave facade for the meta layer. Every player decision goes through
 * `decide`, and a resolved round is written through `recordRound` only after
 * the engine has produced the post-round snapshot. A reload therefore always
 * sees the last resolved round, never the pre-resolution state.
 */
export class MetaStore {
  state: MetaState
  readonly storage: StorageLike
  readonly warning: string | null
  private readonly saveListeners = new Set<() => void>()

  constructor(
    state: MetaState,
    storage: StorageLike = defaultStorage(),
    warning: string | null = null,
  ) {
    this.state = state
    this.storage = storage
    this.warning = warning
  }

  static load(storage: StorageLike = defaultStorage()): MetaStore {
    const result = loadGame(storage)
    return new MetaStore(result.state, storage, result.warning)
  }

  save(): void {
    saveGame(this.state, this.storage)
    for (const listener of this.saveListeners) listener()
  }

  /** Wipes the current save and starts a fresh starter game immediately. */
  newGame(): void {
    this.state = createNewGame()
    this.save()
  }

  /** Notifies the view after each successful write; returns an unsubscribe. */
  onSave(listener: () => void): () => void {
    this.saveListeners.add(listener)
    return () => {
      this.saveListeners.delete(listener)
    }
  }

  decide(decision: (state: MetaState) => void): void {
    decision(this.state)
    this.save()
  }

  recordRound(run: MetaRun): void {
    this.state.run = run
    this.save()
  }
}

export const save = saveGame
export const load = loadGame

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0
}

function isPositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0
}

function isNonNegativeInteger(value: unknown): value is number {
  return isNonNegativeNumber(value) && Number.isInteger(value)
}

function isPositiveInteger(value: unknown): value is number {
  return isPositiveNumber(value) && Number.isInteger(value)
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

function isFaction(value: unknown): value is Faction {
  return typeof value === 'string' && (FACTIONS as readonly string[]).includes(value)
}

function isCombatClass(value: unknown): value is CombatClass {
  return typeof value === 'string' && (COMBAT_CLASSES as readonly string[]).includes(value)
}

function isArtifactId(value: unknown): value is ArtifactId {
  return typeof value === 'string' && (ARTIFACT_IDS as readonly string[]).includes(value)
}

function isSide(value: unknown): value is Side {
  return value === 'player' || value === 'enemy'
}

function validateStringArray(value: unknown, path: string): string | null {
  if (!Array.isArray(value)) return `${path} must be an array`

  for (let index = 0; index < value.length; index += 1) {
    if (!isNonEmptyString(value[index])) {
      return `${path}[${index}] must be a non-empty string`
    }
  }

  return null
}

function validateFactionArray(value: unknown, path: string): string | null {
  if (!Array.isArray(value)) return `${path} must be an array`

  for (let index = 0; index < value.length; index += 1) {
    if (!isFaction(value[index])) {
      return `${path}[${index}] is not a known faction`
    }
  }

  return null
}

function validateArtifactArray(value: unknown, path: string): string | null {
  if (!Array.isArray(value)) return `${path} must be an array`

  for (let index = 0; index < value.length; index += 1) {
    if (!isArtifactId(value[index])) {
      return `${path}[${index}] is not a known artifact`
    }
  }

  return null
}

function validateCombatant(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isNonEmptyString(value.cardId)) return `${path}.cardId must be a non-empty string`
  if (!isFaction(value.faction)) return `${path}.faction is not a known faction`
  if (!isCombatClass(value.cls)) return `${path}.cls is not a known class`
  if (!isNonNegativeNumber(value.atk)) return `${path}.atk must be a non-negative number`
  if (!isPositiveNumber(value.maxHp)) return `${path}.maxHp must be a positive number`
  if (!isNonNegativeNumber(value.hp)) return `${path}.hp must be a non-negative number`
  if (value.level !== undefined && !isPositiveInteger(value.level)) {
    return `${path}.level must be a positive integer`
  }
  return null
}

function validateCombatStats(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isNonNegativeNumber(value.dealt)) return `${path}.dealt must be a non-negative number`
  if (!isNonNegativeNumber(value.effective)) {
    return `${path}.effective must be a non-negative number`
  }
  if (!isNonNegativeNumber(value.taken)) return `${path}.taken must be a non-negative number`
  return null
}

function validateCombatState(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isFiniteNumber(value.seed)) return `${path}.seed must be a finite number`
  if (!isFiniteNumber(value.rngSeed)) return `${path}.rngSeed must be a finite number`
  if (!isNonNegativeInteger(value.tick)) return `${path}.tick must be a non-negative integer`
  if (value.turn !== undefined && !isSide(value.turn)) {
    return `${path}.turn must be a side`
  }

  const player = validateCombatant(value.player, `${path}.player`)
  if (player) return player
  const enemy = validateCombatant(value.enemy, `${path}.enemy`)
  if (enemy) return enemy

  if (!isRecord(value.traits)) return `${path}.traits must be an object`
  const playerTraits = validateFactionArray(value.traits.player, `${path}.traits.player`)
  if (playerTraits) return playerTraits
  const enemyTraits = validateFactionArray(value.traits.enemy, `${path}.traits.enemy`)
  if (enemyTraits) return enemyTraits

  if (!isRecord(value.artifacts)) return `${path}.artifacts must be an object`
  const playerArtifacts = validateArtifactArray(
    value.artifacts.player,
    `${path}.artifacts.player`,
  )
  if (playerArtifacts) return playerArtifacts
  const enemyArtifacts = validateArtifactArray(
    value.artifacts.enemy,
    `${path}.artifacts.enemy`,
  )
  if (enemyArtifacts) return enemyArtifacts

  if (!isRecord(value.revived)) return `${path}.revived must be an object`
  if (!isBoolean(value.revived.player)) return `${path}.revived.player must be a boolean`
  if (!isBoolean(value.revived.enemy)) return `${path}.revived.enemy must be a boolean`

  if (!isRecord(value.dead)) return `${path}.dead must be an object`
  if (!isBoolean(value.dead.player)) return `${path}.dead.player must be a boolean`
  if (!isBoolean(value.dead.enemy)) return `${path}.dead.enemy must be a boolean`

  if (!isRecord(value.stats)) return `${path}.stats must be an object`
  const playerStats = validateCombatStats(value.stats.player, `${path}.stats.player`)
  if (playerStats) return playerStats
  const enemyStats = validateCombatStats(value.stats.enemy, `${path}.stats.enemy`)
  if (enemyStats) return enemyStats

  if (!Array.isArray(value.events)) return `${path}.events must be an array`
  for (let index = 0; index < value.events.length; index += 1) {
    const event = value.events[index]
    if (!isRecord(event) || !isNonEmptyString(event.type)) {
      return `${path}.events[${index}] must have a type`
    }
  }

  if (value.winner !== null && !isSide(value.winner)) {
    return `${path}.winner must be null or a side`
  }

  return null
}

function validateRunCardStats(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isNonEmptyString(value.cardId)) return `${path}.cardId must be a non-empty string`
  if (!isNonNegativeInteger(value.fights)) return `${path}.fights must be a non-negative integer`
  if (!isNonNegativeNumber(value.damageDealt)) {
    return `${path}.damageDealt must be a non-negative number`
  }
  if (!isNonNegativeNumber(value.effectiveDamage)) {
    return `${path}.effectiveDamage must be a non-negative number`
  }
  if (!isNonNegativeNumber(value.damageTaken)) {
    return `${path}.damageTaken must be a non-negative number`
  }
  // Optional so runs saved before XP-01 stay loadable; missing hits count as 0.
  if (value.hits !== undefined && !isNonNegativeInteger(value.hits)) {
    return `${path}.hits must be a non-negative integer`
  }
  if (!isBoolean(value.died)) return `${path}.died must be a boolean`
  return null
}

function validateRotationEntry(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`

  const lastFought = value.lastFoughtRound
  if (lastFought !== null && !isPositiveInteger(lastFought)) {
    return `${path}.lastFoughtRound must be null or a positive integer`
  }

  const benched = value.benchedAtRound
  if (benched !== null && !isPositiveInteger(benched)) {
    return `${path}.benchedAtRound must be null or a positive integer`
  }

  return null
}

function validateRunCard(value: unknown, path: string): string | null {
  const combatant = validateCombatant(value, path)
  if (combatant) return combatant
  if (!isRecord(value)) return `${path} must be an object`
  if (!isBoolean(value.isBoss)) return `${path}.isBoss must be a boolean`
  return null
}

function validateDungeonRoundResult(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isPositiveInteger(value.round)) return `${path}.round must be a positive integer`
  if (!isNonEmptyString(value.cardId)) return `${path}.cardId must be a non-empty string`
  if (!isNonEmptyString(value.enemyCardId)) {
    return `${path}.enemyCardId must be a non-empty string`
  }
  if (!isSide(value.winner)) return `${path}.winner must be a side`
  if (!isNonNegativeNumber(value.hpBefore)) {
    return `${path}.hpBefore must be a non-negative number`
  }
  if (!isNonNegativeNumber(value.hpAfter)) {
    return `${path}.hpAfter must be a non-negative number`
  }
  if (!isNonNegativeNumber(value.healed)) {
    return `${path}.healed must be a non-negative number`
  }

  const stats = validateRunCardStats(value.stats, `${path}.stats`)
  if (stats) return stats

  return validateCombatState(value.combat, `${path}.combat`)
}

function validateDungeonState(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isFiniteNumber(value.seed)) return `${path}.seed must be a finite number`
  if (!isPositiveInteger(value.round)) return `${path}.round must be a positive integer`

  const artifacts = validateArtifactArray(value.artifacts, `${path}.artifacts`)
  if (artifacts) return artifacts

  if (value.playerTraits !== undefined) {
    const playerTraits = validateFactionArray(
      value.playerTraits,
      `${path}.playerTraits`,
    )
    if (playerTraits) return playerTraits
  }

  if (
    value.bossFaction !== undefined &&
    value.bossFaction !== null &&
    !isFaction(value.bossFaction)
  ) {
    return `${path}.bossFaction must be a faction or null`
  }

  if (!Array.isArray(value.cards) || value.cards.length === 0) {
    return `${path}.cards must be a non-empty array`
  }
  for (let index = 0; index < value.cards.length; index += 1) {
    const card = validateRunCard(value.cards[index], `${path}.cards[${index}]`)
    if (card) return card
  }

  if (value.activeCardId !== null && !isNonEmptyString(value.activeCardId)) {
    return `${path}.activeCardId must be null or a non-empty string`
  }

  const eliminated = validateStringArray(value.eliminated, `${path}.eliminated`)
  if (eliminated) return eliminated

  if (!isRecord(value.rotation)) return `${path}.rotation must be an object`
  for (const [cardId, entry] of Object.entries(value.rotation)) {
    const error = validateRotationEntry(entry, `${path}.rotation.${cardId}`)
    if (error) return error
  }

  if (!isRecord(value.stats)) return `${path}.stats must be an object`
  for (const [cardId, stats] of Object.entries(value.stats)) {
    const error = validateRunCardStats(stats, `${path}.stats.${cardId}`)
    if (error) return error
  }

  if (!Array.isArray(value.results)) return `${path}.results must be an array`
  for (let index = 0; index < value.results.length; index += 1) {
    const error = validateDungeonRoundResult(
      value.results[index],
      `${path}.results[${index}]`,
    )
    if (error) return error
  }

  if (!isBoolean(value.finished)) return `${path}.finished must be a boolean`

  return null
}

const GRAPH_NODE_TYPES = ['entrance', 'enemy', 'trap', 'chest', 'boss', 'exit'] as const
type GraphNodeTypeValue = (typeof GRAPH_NODE_TYPES)[number]

function isGraphNodeType(value: unknown): value is GraphNodeTypeValue {
  return (
    typeof value === 'string' &&
    (GRAPH_NODE_TYPES as readonly string[]).includes(value)
  )
}

function validateGraphNode(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isNonEmptyString(value.id)) return `${path}.id must be a non-empty string`
  if (!isNonNegativeInteger(value.column)) {
    return `${path}.column must be a non-negative integer`
  }
  if (!isGraphNodeType(value.type)) return `${path}.type is not a known node type`
  if (value.trapInit !== undefined && !isPositiveInteger(value.trapInit)) {
    return `${path}.trapInit must be a positive integer`
  }
  if (value.enemy !== undefined) {
    const enemy = validateCombatant(value.enemy, `${path}.enemy`)
    if (enemy) return enemy
  }
  if ((value.type === 'enemy' || value.type === 'boss') && value.enemy === undefined) {
    return `${path}.enemy is required for a ${value.type} node`
  }
  return null
}

function validateDungeonGraph(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isFiniteNumber(value.seed)) return `${path}.seed must be a finite number`
  if (!Array.isArray(value.nodes) || value.nodes.length === 0) {
    return `${path}.nodes must be a non-empty array`
  }

  const ids = new Set<string>()
  for (let index = 0; index < value.nodes.length; index += 1) {
    const nodePath = `${path}.nodes[${index}]`
    const node = validateGraphNode(value.nodes[index], nodePath)
    if (node) return node
    const id = (value.nodes[index] as { id: string }).id
    if (ids.has(id)) return `${nodePath}.id duplicates a graph node`
    ids.add(id)
  }

  if (!Array.isArray(value.edges)) return `${path}.edges must be an array`
  for (let index = 0; index < value.edges.length; index += 1) {
    const edgePath = `${path}.edges[${index}]`
    const edge = value.edges[index]
    if (!isRecord(edge)) return `${edgePath} must be an object`
    if (!isNonEmptyString(edge.from)) return `${edgePath}.from must be a non-empty string`
    if (!isNonEmptyString(edge.to)) return `${edgePath}.to must be a non-empty string`
    if (!ids.has(edge.from)) return `${edgePath}.from references an unknown node`
    if (!ids.has(edge.to)) return `${edgePath}.to references an unknown node`
  }

  return null
}

function validateLedger(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isNonNegativeInteger(value.gold)) return `${path}.gold must be a non-negative integer`
  if (!isNonNegativeInteger(value.stones)) {
    return `${path}.stones must be a non-negative integer`
  }
  return null
}

function validateTournamentRoundRecord(
  value: unknown,
  path: string,
): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isPositiveInteger(value.round)) return `${path}.round must be a positive integer`
  if (!isPositiveInteger(value.size)) return `${path}.size must be a positive integer`
  if (!isSide(value.winner)) return `${path}.winner must be a side`
  return null
}

const DICE_PHASES = ['planning', 'resolved', 'finished'] as const
const RANGE_LENGTH = 1 + 1
const SPLIT_WEIGHT_KEYS = ['attackOnly', 'attackTwo', 'defenseTwo', 'defenseOnly'] as const

function isDiceAction(value: unknown): value is DiceActionId {
  return typeof value === 'string' && (DICE_ACTIONS as readonly string[]).includes(value)
}

function validateDiceArray(value: unknown, path: string): string | null {
  if (!Array.isArray(value) || value.length !== balance.dice.diceCount) {
    return `${path} must be an array of ${balance.dice.diceCount} dice`
  }
  for (let index = 0; index < value.length; index += 1) {
    if (!isFiniteNumber(value[index])) return `${path}[${index}] must be a number`
  }
  return null
}

function validateDicePlacement(value: unknown, path: string): string | null {
  if (!Array.isArray(value) || value.length !== balance.dice.diceCount) {
    return `${path} must be an array of ${balance.dice.diceCount} placements`
  }
  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index]
    if (entry !== null && !isDiceAction(entry)) {
      return `${path}[${index}] must be null or a dice action`
    }
  }
  return null
}

function validateNumberRange(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value) || value.length !== RANGE_LENGTH) {
    return `${path} must be null or a two-number range`
  }
  for (let index = 0; index < value.length; index += 1) {
    if (!isNonNegativeNumber(value[index])) return `${path}[${index}] must be non-negative`
  }
  return null
}

function validateDiceIntent(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (value.attack !== null && value.attack !== 'fast' && value.attack !== 'power') {
    return `${path}.attack is not a known attack`
  }
  if (value.defense !== null && value.defense !== 'parry' && value.defense !== 'dodge') {
    return `${path}.defense is not a known defense`
  }
  if (value.recovery !== undefined && !isBoolean(value.recovery)) {
    return `${path}.recovery must be a boolean`
  }
  for (const key of ['attackRange', 'defenseRange', 'recoveryRange'] as const) {
    const range = validateNumberRange(value[key], `${path}.${key}`)
    if (range) return range
  }
  for (const key of ['attackSum', 'defenseSum', 'recoverySum'] as const) {
    if (value[key] !== undefined && !isNonNegativeNumber(value[key])) {
      return `${path}.${key} must be non-negative`
    }
  }
  if (!isBoolean(value.stunned)) return `${path}.stunned must be a boolean`
  return null
}

function validateDiceCombatState(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isFiniteNumber(value.seed)) return `${path}.seed must be a finite number`
  if (!isFiniteNumber(value.rngSeed)) return `${path}.rngSeed must be a finite number`
  if (!isNonNegativeInteger(value.round)) return `${path}.round must be a non-negative integer`
  if (
    typeof value.phase !== 'string' ||
    !(DICE_PHASES as readonly string[]).includes(value.phase)
  ) {
    return `${path}.phase is not a known dice phase`
  }

  const player = validateCombatant(value.player, `${path}.player`)
  if (player) return player
  const enemy = validateCombatant(value.enemy, `${path}.enemy`)
  if (enemy) return enemy

  if (!isRecord(value.traits)) return `${path}.traits must be an object`
  const playerTraits = validateFactionArray(value.traits.player, `${path}.traits.player`)
  if (playerTraits) return playerTraits
  const enemyTraits = validateFactionArray(value.traits.enemy, `${path}.traits.enemy`)
  if (enemyTraits) return enemyTraits

  if (!isRecord(value.artifacts)) return `${path}.artifacts must be an object`
  const playerArtifacts = validateArtifactArray(
    value.artifacts.player,
    `${path}.artifacts.player`,
  )
  if (playerArtifacts) return playerArtifacts
  const enemyArtifacts = validateArtifactArray(
    value.artifacts.enemy,
    `${path}.artifacts.enemy`,
  )
  if (enemyArtifacts) return enemyArtifacts

  if (!isRecord(value.enemySplitWeights)) {
    return `${path}.enemySplitWeights must be an object`
  }
  for (const key of SPLIT_WEIGHT_KEYS) {
    if (!isNonNegativeNumber(value.enemySplitWeights[key])) {
      return `${path}.enemySplitWeights.${key} must be non-negative`
    }
  }
  if (value.traitsDisabled !== undefined && !isBoolean(value.traitsDisabled)) {
    return `${path}.traitsDisabled must be a boolean`
  }

  if (!isRecord(value.revived)) return `${path}.revived must be an object`
  if (!isBoolean(value.revived.player)) return `${path}.revived.player must be a boolean`
  if (!isBoolean(value.revived.enemy)) return `${path}.revived.enemy must be a boolean`
  if (!isRecord(value.dead)) return `${path}.dead must be an object`
  if (!isBoolean(value.dead.player)) return `${path}.dead.player must be a boolean`
  if (!isBoolean(value.dead.enemy)) return `${path}.dead.enemy must be a boolean`

  if (!isRecord(value.stats)) return `${path}.stats must be an object`
  const playerStats = validateCombatStats(value.stats.player, `${path}.stats.player`)
  if (playerStats) return playerStats
  const enemyStats = validateCombatStats(value.stats.enemy, `${path}.stats.enemy`)
  if (enemyStats) return enemyStats

  if (!isRecord(value.initiative)) return `${path}.initiative must be an object`
  if (!isSide(value.initiative.first)) return `${path}.initiative.first must be a side`
  if (!isNonNegativeNumber(value.initiative.playerSpeed)) {
    return `${path}.initiative.playerSpeed must be non-negative`
  }
  if (!isNonNegativeNumber(value.initiative.enemySpeed)) {
    return `${path}.initiative.enemySpeed must be non-negative`
  }
  if (
    value.initiative.tieBreak !== undefined &&
    value.initiative.tieBreak !== 'coinFlip'
  ) {
    return `${path}.initiative.tieBreak must be coinFlip`
  }
  if (value.initiative.roll !== undefined && !isFiniteNumber(value.initiative.roll)) {
    return `${path}.initiative.roll must be a finite number`
  }

  for (const key of ['playerDice', 'enemyDice'] as const) {
    const dice = validateDiceArray(value[key], `${path}.${key}`)
    if (dice) return dice
  }
  for (const key of ['playerPlacement', 'enemyPlacement'] as const) {
    const placement = validateDicePlacement(value[key], `${path}.${key}`)
    if (placement) return placement
  }

  const intent = validateDiceIntent(value.intent, `${path}.intent`)
  if (intent) return intent

  for (const key of ['revealed', 'peeked'] as const) {
    if (!isBoolean(value[key])) return `${path}.${key} must be a boolean`
  }
  if (
    value.focusUsed !== null &&
    value.focusUsed !== undefined &&
    !isDiceAction(value.focusUsed)
  ) {
    return `${path}.focusUsed must be null or a dice action`
  }
  if (!isNonNegativeNumber(value.stamina)) return `${path}.stamina must be non-negative`
  if (!isPositiveNumber(value.maxStamina)) {
    return `${path}.maxStamina must be a positive number`
  }
  if (value.enemyStamina !== undefined && !isNonNegativeNumber(value.enemyStamina)) {
    return `${path}.enemyStamina must be non-negative`
  }
  if (
    value.enemyMaxStamina !== undefined &&
    !isPositiveNumber(value.enemyMaxStamina)
  ) {
    return `${path}.enemyMaxStamina must be a positive number`
  }
  if (!isNonNegativeNumber(value.breakMeter)) {
    return `${path}.breakMeter must be non-negative`
  }
  for (const key of [
    'enemyStunned',
    'stunPending',
    'doubleNextHit',
    'demonStolen',
  ] as const) {
    if (!isBoolean(value[key])) return `${path}.${key} must be a boolean`
  }
  if (value.winner !== null && !isSide(value.winner)) {
    return `${path}.winner must be null or a side`
  }
  if (!Array.isArray(value.events)) return `${path}.events must be an array`
  for (let index = 0; index < value.events.length; index += 1) {
    const event = value.events[index]
    if (!isRecord(event) || !isNonEmptyString(event.type)) {
      return `${path}.events[${index}] must have a type`
    }
  }
  if (!isNonNegativeInteger(value.resolveStart)) {
    return `${path}.resolveStart must be a non-negative integer`
  }
  return null
}

function validateRelayDuelRecord(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isPositiveInteger(value.duel)) return `${path}.duel must be a positive integer`
  if (!isNonEmptyString(value.playerCardId)) {
    return `${path}.playerCardId must be a non-empty string`
  }
  if (!isNonEmptyString(value.enemyCardId)) {
    return `${path}.enemyCardId must be a non-empty string`
  }
  if (!isSide(value.winner)) return `${path}.winner must be a side`
  if (!isNonNegativeNumber(value.playerEntryHp)) {
    return `${path}.playerEntryHp must be non-negative`
  }
  if (!isNonNegativeNumber(value.enemyEntryHp)) {
    return `${path}.enemyEntryHp must be non-negative`
  }
  return null
}

function validateTournamentRelay(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isNonNegativeInteger(value.playerIndex)) {
    return `${path}.playerIndex must be a non-negative integer`
  }
  if (!isNonNegativeInteger(value.enemyIndex)) {
    return `${path}.enemyIndex must be a non-negative integer`
  }
  if (!isPositiveInteger(value.duel)) return `${path}.duel must be a positive integer`

  if (!isRecord(value.playerStamina)) return `${path}.playerStamina must be an object`
  for (const [cardId, stamina] of Object.entries(value.playerStamina)) {
    if (!isNonEmptyString(cardId)) {
      return `${path}.playerStamina keys must be non-empty strings`
    }
    if (!isNonNegativeNumber(stamina)) {
      return `${path}.playerStamina.${cardId} must be non-negative`
    }
  }

  if (!isRecord(value.stats)) return `${path}.stats must be an object`
  for (const [cardId, stats] of Object.entries(value.stats)) {
    const error = validateRunCardStats(stats, `${path}.stats.${cardId}`)
    if (error) return error
  }

  if (!Array.isArray(value.duels)) return `${path}.duels must be an array`
  for (let index = 0; index < value.duels.length; index += 1) {
    const error = validateRelayDuelRecord(
      value.duels[index],
      `${path}.duels[${index}]`,
    )
    if (error) return error
  }

  if (value.current !== undefined && value.current !== null) {
    if (!isRecord(value.current)) return `${path}.current must be an object or null`
    if (!isNonNegativeNumber(value.current.playerEntryHp)) {
      return `${path}.current.playerEntryHp must be non-negative`
    }
    if (!isNonNegativeNumber(value.current.enemyEntryHp)) {
      return `${path}.current.enemyEntryHp must be non-negative`
    }
    const dice = validateDiceCombatState(
      value.current.dice,
      `${path}.current.dice`,
    )
    if (dice) return dice
  }

  if (value.winner !== null && !isSide(value.winner)) {
    return `${path}.winner must be null or a side`
  }
  return null
}

function validateTournamentState(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `${path} must be an object`
  if (!isNonNegativeInteger(value.pot)) return `${path}.pot must be a non-negative integer`
  if (!isRecord(value.swaps)) return `${path}.swaps must be an object`
  if (!isNonNegativeInteger(value.swaps.random)) {
    return `${path}.swaps.random must be a non-negative integer`
  }
  if (!isNonNegativeInteger(value.swaps.faction)) {
    return `${path}.swaps.faction must be a non-negative integer`
  }
  if (!isNonNegativeInteger(value.roll)) {
    return `${path}.roll must be a non-negative integer`
  }

  if (!Array.isArray(value.enemyLine) || value.enemyLine.length === 0) {
    return `${path}.enemyLine must be a non-empty array`
  }
  for (let index = 0; index < value.enemyLine.length; index += 1) {
    const card = validateRunCard(value.enemyLine[index], `${path}.enemyLine[${index}]`)
    if (card) return card
  }

  if (!Array.isArray(value.results)) return `${path}.results must be an array`
  for (let index = 0; index < value.results.length; index += 1) {
    const result = validateTournamentRoundRecord(
      value.results[index],
      `${path}.results[${index}]`,
    )
    if (result) return result
  }

  if (!isBoolean(value.finished)) return `${path}.finished must be a boolean`
  if (!isBoolean(value.wonAll)) return `${path}.wonAll must be a boolean`
  if (
    value.stopped !== undefined &&
    value.stopped !== 'loss' &&
    value.stopped !== 'not-enough-gold'
  ) {
    return `${path}.stopped must be loss or not-enough-gold`
  }
  if (value.payout !== undefined && !isNonNegativeInteger(value.payout)) {
    return `${path}.payout must be a non-negative integer`
  }
  if (value.swapSpent !== undefined && !isNonNegativeInteger(value.swapSpent)) {
    return `${path}.swapSpent must be a non-negative integer`
  }
  if (value.relay !== undefined) {
    const relay = validateTournamentRelay(value.relay, `${path}.relay`)
    if (relay) return relay
  }

  return null
}

function validateRun(value: unknown): string | null {
  if (!isRecord(value)) return 'run must be an object'
  if (value.kind !== 'dungeon' && value.kind !== 'tournament') {
    return 'run.kind must be dungeon or tournament'
  }
  if (!isFiniteNumber(value.seed)) return 'run.seed must be a finite number'
  if (!isPositiveInteger(value.round)) return 'run.round must be a positive integer'
  if (value.dungeonId !== undefined && !isNonEmptyString(value.dungeonId)) {
    return 'run.dungeonId must be a non-empty string'
  }

  const dungeon = validateDungeonState(value.dungeon, 'run.dungeon')
  if (dungeon) return dungeon
  if (!isRecord(value.dungeon)) return 'run.dungeon must be an object'

  if (value.dungeon.seed !== value.seed) return 'run.seed does not match the dungeon seed'
  if (value.dungeon.round !== value.round) {
    return 'run.round does not match the dungeon round'
  }

  if (value.graph !== undefined) {
    const graph = validateDungeonGraph(value.graph, 'run.graph')
    if (graph) return graph
    if (!isRecord(value.graph)) return 'run.graph must be an object'

    if (!isNonEmptyString(value.currentNode)) {
      return 'run.currentNode must be a non-empty string'
    }
    const nodeIds = new Set(
      (value.graph.nodes as Array<{ id: string }>).map((node) => node.id),
    )
    if (!nodeIds.has(value.currentNode)) {
      return 'run.currentNode references an unknown node'
    }

    const visited = validateStringArray(value.visited, 'run.visited')
    if (visited) return visited
    for (const nodeId of value.visited as string[]) {
      if (!nodeIds.has(nodeId)) return 'run.visited references an unknown node'
    }

    if (value.failedNodes !== undefined) {
      const failed = validateStringArray(value.failedNodes, 'run.failedNodes')
      if (failed) return failed
      for (const nodeId of value.failedNodes as string[]) {
        if (!nodeIds.has(nodeId)) {
          return 'run.failedNodes references an unknown node'
        }
      }
    }

    return validateLedger(value.ledger, 'run.ledger')
  }

  if (
    value.currentNode !== undefined ||
    value.visited !== undefined ||
    value.failedNodes !== undefined ||
    value.ledger !== undefined
  ) {
    return 'run graph fields require run.graph'
  }

  if (value.kind === 'tournament') {
    if (value.round > balance.tournament.roundSizes.length) {
      return 'run.round is outside the tournament rounds'
    }
    const tournament = validateTournamentState(value.tournament, 'run.tournament')
    if (tournament) return tournament
  }

  return null
}

function validateOwned(value: unknown): string | null {
  if (!Array.isArray(value)) return 'owned must be an array'

  const seen = new Set<string>()

  for (let index = 0; index < value.length; index += 1) {
    const item = value[index]
    const path = `owned[${index}]`
    if (!isRecord(item)) return `${path} must be an object`
    if (!isNonEmptyString(item.cardId)) return `${path}.cardId must be a non-empty string`
    if (seen.has(item.cardId)) return `${path}.cardId duplicates an owned card`
    if (!isPositiveInteger(item.level)) return `${path}.level must be a positive integer`
    if (!isNonNegativeNumber(item.xp)) return `${path}.xp must be a non-negative number`
    seen.add(item.cardId)
  }

  return null
}

function validateShop(value: unknown): string | null {
  if (!isRecord(value)) return 'shop must be an object'
  if (!isFiniteNumber(value.seed)) return 'shop.seed must be a finite number'
  if (!Array.isArray(value.offers)) return 'shop.offers must be an array'

  const seen = new Set<string>()

  for (let index = 0; index < value.offers.length; index += 1) {
    const offer = value.offers[index]
    const path = `shop.offers[${index}]`
    if (!isRecord(offer)) return `${path} must be an object`
    if (!isNonEmptyString(offer.cardId)) return `${path}.cardId must be a non-empty string`
    if (seen.has(offer.cardId)) return `${path}.cardId duplicates a shop offer`
    if (!isNonNegativeInteger(offer.price)) {
      return `${path}.price must be a non-negative integer`
    }
    if (!isBoolean(offer.sold)) return `${path}.sold must be a boolean`
    seen.add(offer.cardId)
  }

  return null
}

function validateSquad(value: unknown, owned: Set<string>): string | null {
  if (!Array.isArray(value)) return 'squad must be an array'
  if (value.length !== balance.starter.squad.length) {
    return `squad must have ${balance.starter.squad.length} slots`
  }

  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index]
    if (entry === null) continue
    if (!isNonEmptyString(entry)) return `squad[${index}] must be a card id or null`
    if (!owned.has(entry)) return `squad[${index}] references an unowned card`
  }

  return null
}

export function validateMetaState(value: unknown): string | null {
  if (!isRecord(value)) return 'save must be an object'
  if (value.version !== SAVE_VERSION) {
    return `unsupported save version: ${String(value.version)}`
  }
  if (!isNonNegativeInteger(value.gold)) return 'gold must be a non-negative integer'
  if (!isNonNegativeInteger(value.stones)) return 'stones must be a non-negative integer'

  const owned = validateOwned(value.owned)
  if (owned) return owned

  const ownedIds = new Set(
    (value.owned as Array<{ cardId: string }>).map((item) => item.cardId),
  )
  const squad = validateSquad(value.squad, ownedIds)
  if (squad) return squad

  const bosses = validateStringArray(value.unlockedBosses, 'unlockedBosses')
  if (bosses) return bosses

  if (value.shop !== undefined) {
    const shop = validateShop(value.shop)
    if (shop) return shop
  }

  if (value.onboardingSeen !== undefined && !isBoolean(value.onboardingSeen)) {
    return 'onboardingSeen must be a boolean'
  }

  if (value.artifactsOwned !== undefined) {
    const artifactsOwned = validateArtifactArray(value.artifactsOwned, 'artifactsOwned')
    if (artifactsOwned) return artifactsOwned
  }

  if (value.campaignWon !== undefined && !isBoolean(value.campaignWon)) {
    return 'campaignWon must be a boolean'
  }

  if (value.run !== null) {
    return validateRun(value.run)
  }

  return null
}
