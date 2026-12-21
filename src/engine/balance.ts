import { assetUrl } from '../assetUrl.ts'
import type { CombatClass, Faction } from './types.ts'

export const COMBAT_ORDERS = ['speed'] as const
export const TIE_BREAKS = ['coinFlip'] as const
export const POT_PAYOUTS = ['winAllThree'] as const
export const ROTATIONS = ['benchedUntilAllOthersFought'] as const
export const CANCELLED_BY = ['death', 'demonMirror'] as const

/** Dungeon order used by `dungeonArtifacts`; keys match the balance file. */
export const DUNGEON_ARTIFACT_KEYS = ['dungeon1', 'dungeon2', 'dungeon3'] as const
export type DungeonArtifactKey = (typeof DUNGEON_ARTIFACT_KEYS)[number]

export type CombatOrder = (typeof COMBAT_ORDERS)[number]
export type TieBreak = (typeof TIE_BREAKS)[number]
export type PotPayout = (typeof POT_PAYOUTS)[number]
export type Rotation = (typeof ROTATIONS)[number]
export type CancelReason = (typeof CANCELLED_BY)[number]

export interface CombatConfig {
  tickMs: number
  order: string
  tieBreak: string
  defaultSeed: number
  speedOptions: number[]
  damageMode?: string
  classSpeed: Record<CombatClass, number>
}

export type MatrixRow = Record<CombatClass, number>
export type Matrix = Record<CombatClass, MatrixRow>

export interface SuppressTrait {
  type: string
}

export interface ReviveTrait {
  type: string
  hpPercent: number
  perCombat: number
}

export interface BerserkTrait {
  type: string
  atkPerMissingStep: number
  missingStepPercent: number
  dynamicPerTick: boolean
}

export interface StealTrait {
  type: string
  hpPercent: number
  atk: number
  enemyAtkFloor: number
  oncePerRun: boolean
  cancelledBy: string[]
}

export interface TraitConfigs {
  light: SuppressTrait
  darkness: ReviveTrait
  horde: BerserkTrait
  demon: StealTrait
}

export type TraitConfig = TraitConfigs[Faction]

export interface TraitActivationConfig {
  playerRequiresBossBanner: boolean
  enemyRequiresDungeonBossFaction: boolean
  tournamentAllTraitsOff: boolean
}

export interface XpConfig {
  /** 🔒 FULL: damage-based XP is off while this is 0 (prototype XP-01). */
  ratePerDamage: number
  /** Prototype XP-01: XP granted for every landed hit. */
  perHit: number
  /** Prototype XP-01: end-of-run bonus for every squad card. */
  evacuateBonus: number
  bossClearBonus: number
  thresholds: number[]
  floorAtCurrentLevel: boolean
  /** 🔒 FULL: kept for the full damage-XP model; unused by the prototype. */
  bossSurvivorsBonus: number
  clearDeathPenalty: number
  failPenalty: number
}

export interface ProgressionConfig {
  bossUnlockMinLevel: number
  bossUnlockCards: number
}

export interface VitalityArtifactConfig {
  maxHpPercent: number
}

export interface SharpeningArtifactConfig {
  atk: number
}

export interface RegenerationArtifactConfig {
  healAfterRoundPercent: number
}

export interface ThornsArtifactConfig {
  reflectPercent: number
}

export interface ArtifactsConfig {
  vitality: VitalityArtifactConfig
  sharpening: SharpeningArtifactConfig
  regeneration: RegenerationArtifactConfig
  thorns: ThornsArtifactConfig
}

export interface EconomyConfig {
  startGold: number
  dungeonGoldPerRound: number[]
  /**
   * Legacy linear-run milestones. The node-map run no longer reads this:
   * stones now come from chest and boss nodes only (DUN-02).
   */
  dungeonStoneRounds: number[]
  stonePerMilestone: number
  /** Chest node reward (DUN-02). */
  chestGold: number
  chestStone: number
  bossGoldBonus: number
  bossStoneBonus: number
  swapRandomCost: number
  swapFactionCost: number
  tournamentBetPerRound: number
  /** Extra gold paid on top of the pot for a 3/3 sweep. */
  tournamentWinBonus: number
  /** Percent of all swap spend returned on a 3/3 sweep. */
  tournamentSwapRefundPercent: number
  cardPriceRange: number[]
  shopSize: number
  /** Stones charged for a manual shop reroll (SHOP-01). */
  shopRerollStoneCost: number
  stoneCostLevel2: number
  stoneCostLevel3: number
}

export interface SquadConfig {
  slots: string[]
  bossOptional: boolean
  minToEnter: number
}

export interface StarterConfig {
  roster: string[]
  squad: (string | null)[]
}

export interface TournamentConfig {
  roundSizes: number[]
  borrowedLevelsByRound: number[]
  potPayout: string
  orderRandom: boolean
  swapsPerRound: Record<'random' | 'faction', number>
}

export interface DungeonConfig {
  rounds: number
  bossRound: number
  bossCardDeployRound: number
  healInsideDungeon: boolean
  evacuateAfterRound: number
  rotation: string
}

/** Density range for one dungeon's random normal columns. */
export interface NodeMapDensity {
  min: number
  max: number
}

/** Seeded node-map generation and event rules (DUN-02). */
export interface NodeMapConfig {
  columns: number
  chestColumn: number
  /** Column where the chest-or-trap branch sits. */
  branchColumn: number
  bossColumn: number
  minSkipColumn: number
  skip: number
  /** Explicit +2 sources: 4→6, 6→8, 7→9. */
  skipSources: number[]
  minOutgoing: number
  maxOutgoing: number
  skipChance: number
  branchChestChance: number
  enemyShare: number
  trapInit: number[]
  trapChancePerPointPercent: number
  trapDamagePercentPerColumn: number
  density: NodeMapDensity[]
}

/** Intent & Break dice combat configuration (CBT-01). */
export interface DiceSplitWeights {
  attackOnly: number
  attackTwo: number
  defenseTwo: number
  defenseOnly: number
}

export interface DiceConfig {
  diceCount: number
  dieSides: number
  maxStamina: number
  cost: {
    fast: number
    power: number
    parry: number
    dodge: number
    ability: number
    recovery: number
    peek: number
    reroll: number
  }
  recoveryGain: number[]
  breakThreshold: number
  doubleHitMultiplier: number
  enemySplitWeights: DiceSplitWeights
  /** Optional per-dungeon overrides keyed by dungeon id (balance.json). */
  enemySplitWeightsByDungeon?: Record<string, DiceSplitWeights>
  enemyLowHpRatio: number
  enemyDefensiveShift: number
  /** Half-width of the hidden split telegraph around the actual enemy sum (CBT-02). */
  telegraphSpread: number
  resolveStepMs: number
  resultDelayMs: number
}

/** Campaign goal: one signature artifact per dungeon, all three to win. */
export interface GoalConfig {
  dungeonArtifacts: Record<DungeonArtifactKey, string>
  goalTarget: number
}

export interface Balance {
  combat: CombatConfig
  matrix: Matrix
  traits: TraitConfigs
  traitActivation: TraitActivationConfig
  xp: XpConfig
  progression: ProgressionConfig
  artifacts: ArtifactsConfig
  dungeonArtifacts: GoalConfig['dungeonArtifacts']
  goalTarget: number
  economy: EconomyConfig
  squad: SquadConfig
  starter: StarterConfig
  tournament: TournamentConfig
  dungeon: DungeonConfig
  dice: DiceConfig
  nodeMap: NodeMapConfig
}

/** Single source of every game number; runtime JSON is typed as `Balance`. */
const rawBalance: unknown =
  import.meta.env.MODE === 'test'
    ? (await import('../../balance.json')).default
    : await fetch(assetUrl('balance.json')).then(async (response) => {
        if (!response.ok) {
          throw new Error(`Failed to load balance.json: HTTP ${response.status}`)
        }
        return response.json() as Promise<unknown>
      })

export const balance: Balance = rawBalance as Balance

export function loadBalance(): Balance {
  return balance
}
