import { reflectDamage, type ArtifactLoadout } from './artifacts.ts'
import { balance, type DiceSplitWeights } from './balance.ts'
import {
  combatSpeed,
  type Combatant,
  type CombatStats,
  type Side,
} from './combat.ts'
import { multiplier } from './matrix.ts'
import { percentOf, percentRatio } from './percent.ts'
import { COIN_FLIP_THRESHOLD, mulberry32Step } from './rng.ts'
import type { Faction } from './types.ts'

export const DICE_ACTIONS = [
  'fast',
  'power',
  'parry',
  'dodge',
  'recovery',
  'ability',
  'peek',
  'reroll',
] as const

export type DiceActionId = (typeof DICE_ACTIONS)[number]
export type DiceActionSlot = 'attack' | 'defense' | 'utility' | 'focus'
export type AttackActionId = 'fast' | 'power'
export type DefenseActionId = 'parry' | 'dodge'

export const ATTACK_ACTIONS: readonly AttackActionId[] = ['fast', 'power']
export const DEFENSE_ACTIONS: readonly DefenseActionId[] = ['parry', 'dodge']

/** Which slot each action occupies; at most one attack and one defense card per round. */
export const ACTION_SLOT: Record<DiceActionId, DiceActionSlot> = {
  fast: 'attack',
  power: 'attack',
  parry: 'defense',
  dodge: 'defense',
  recovery: 'utility',
  ability: 'utility',
  peek: 'focus',
  reroll: 'focus',
}

/** Correct defense for each attack type. */
export const COUNTER_ACTION: Record<AttackActionId, DefenseActionId> = {
  fast: 'parry',
  power: 'dodge',
}

/** Correct attack type that bypasses each defense. */
export const ATTACK_AGAINST_DEFENSE: Record<DefenseActionId, AttackActionId> = {
  parry: 'power',
  dodge: 'fast',
}

export function isAttackAction(action: DiceActionId): action is AttackActionId {
  return action === 'fast' || action === 'power'
}

export function isDefenseAction(action: DiceActionId): action is DefenseActionId {
  return action === 'parry' || action === 'dodge'
}

export function isFocusAction(action: DiceActionId): boolean {
  return action === 'peek' || action === 'reroll'
}

export function counters(defense: DefenseActionId, attack: AttackActionId): boolean {
  return COUNTER_ACTION[attack] === defense
}

export interface EnemyIntent {
  attack: AttackActionId | null
  defense: DefenseActionId | null
  /** True when the enemy placed any dice on Recovery (CBT-06). */
  recovery: boolean
  /** Bounds over the hidden dice split, computed from visible enemy dice. */
  attackRange: [number, number] | null
  defenseRange: [number, number] | null
  recoveryRange: [number, number] | null
  /** Exact hidden powers; only shown after peek or reveal. */
  attackSum: number
  defenseSum: number
  recoverySum: number
  stunned: boolean
}

export type DiceEvent =
  | { type: 'combatStart' }
  | {
      type: 'initiative'
      first: Side
      playerSpeed: number
      enemySpeed: number
      tieBreak?: 'coinFlip'
      roll?: number
    }
  | { type: 'suppress'; side: Side; faction: Faction }
  | { type: 'steal'; to: Side; from: Side; hp: number; atk: number }
  | { type: 'roundStart'; round: number }
  | { type: 'roll'; side: Side; dice: number[] }
  | { type: 'intent'; intent: EnemyIntent }
  | { type: 'focus'; side: Side; action: DiceActionId }
  | { type: 'reroll'; side: Side; dice: number[] }
  | { type: 'reveal'; side: Side; placement: (DiceActionId | null)[] }
  | { type: 'recovery'; side: Side; gain: number }
  | { type: 'stamina'; side: Side; value: number }
  | { type: 'enemyBlocked'; action: DiceActionId }
  | { type: 'ability'; side: Side; faction: Faction; active: boolean }
  | {
      type: 'counter'
      side: Side
      action: DefenseActionId
      attack: AttackActionId
      sum: number
      attackSum: number
      net: number
      blocked: boolean
    }
  | {
      type: 'attack'
      side: Side
      action: AttackActionId
      sum: number
      countered: boolean
      net?: number
    }
  | { type: 'hit'; src: Side; dst: Side; dmg: number; eff: number; partial?: boolean }
  | { type: 'riposte'; src: Side; dst: Side; dmg: number; eff: number }
  | { type: 'break'; side: Side; value: number }
  | { type: 'stun'; side: Side }
  | { type: 'thorns'; src: Side; dst: Side; dmg: number; eff: number }
  | { type: 'revive'; side: Side; hp: number }
  | { type: 'death'; side: Side }
  | { type: 'combatEnd'; winner: Side; stats: Record<Side, CombatStats> }

export interface DiceCombatOptions {
  seed?: number
  playerTraits?: Faction[]
  enemyTraits?: Faction[]
  playerArtifacts?: ArtifactLoadout
  enemyArtifacts?: ArtifactLoadout
  /** Optional dungeon-specific override of `balance.dice.enemySplitWeights`. */
  enemySplitWeights?: DiceSplitWeights
  /** T-15: tournament duels disable every faction trait (ability card off). */
  traitsDisabled?: boolean
  /** Starting player stamina carried from a previous tournament duel. */
  playerStamina?: number
}

export type DiceCombatPhase = 'planning' | 'resolved' | 'finished'

export interface DiceCombatState {
  seed: number
  rngSeed: number
  round: number
  phase: DiceCombatPhase
  player: Combatant
  enemy: Combatant
  traits: Record<Side, Faction[]>
  artifacts: Record<Side, ArtifactLoadout>
  enemySplitWeights: DiceSplitWeights
  /** True in tournament duels where all faction traits are switched off. */
  traitsDisabled: boolean
  revived: Record<Side, boolean>
  dead: Record<Side, boolean>
  stats: Record<Side, CombatStats>
  initiative: {
    first: Side
    playerSpeed: number
    enemySpeed: number
    tieBreak?: 'coinFlip'
    roll?: number
  }
  playerDice: number[]
  enemyDice: number[]
  playerPlacement: (DiceActionId | null)[]
  enemyPlacement: (DiceActionId | null)[]
  intent: EnemyIntent
  revealed: boolean
  peeked: boolean
  focusUsed: DiceActionId | null
  stamina: number
  maxStamina: number
  /** Enemy stamina (CBT-06): its own meter, spent by its cards and restored by recovery. */
  enemyStamina: number
  enemyMaxStamina: number
  breakMeter: number
  /** Enemy skips the current round (set when a Break stun was triggered). */
  enemyStunned: boolean
  /** Enemy will skip the next round. */
  stunPending: boolean
  /** Next player hit (attack) deals double damage. */
  doubleNextHit: boolean
  demonStolen: boolean
  winner: Side | null
  events: DiceEvent[]
  /** Index in `events` where the latest resolution transcript begins. */
  resolveStart: number
}

function nextRandom(state: DiceCombatState): number {
  const step = mulberry32Step(state.rngSeed)
  state.rngSeed = step.state
  return step.value
}

function opposite(side: Side): Side {
  return side === 'player' ? 'enemy' : 'player'
}

function cloneCombatant(combatant: Combatant): Combatant {
  return { ...combatant }
}

function dedupe(factions: Faction[]): Faction[] {
  return Array.from(new Set(factions))
}

function hasTrait(state: DiceCombatState, side: Side, faction: Faction): boolean {
  if (state.traitsDisabled) return false
  return state.traits[side].includes(faction)
}

/** True when the player's faction trait is active (faction banner, TR-01). */
export function abilityAvailable(state: DiceCombatState): boolean {
  if (state.traitsDisabled) return false
  return hasTrait(state, 'player', state.player.faction)
}

function suppressAll(state: DiceCombatState, side: Side): void {
  for (const faction of state.traits[side]) {
    state.events.push({ type: 'suppress', side, faction })
  }
  state.traits[side] = []
}

function applyLight(state: DiceCombatState): void {
  const playerLight = hasTrait(state, 'player', 'light')
  const enemyLight = hasTrait(state, 'enemy', 'light')

  if (playerLight && enemyLight) {
    state.traits.player = state.traits.player.filter((f) => f !== 'light')
    state.traits.enemy = state.traits.enemy.filter((f) => f !== 'light')
    state.events.push({ type: 'suppress', side: 'player', faction: 'light' })
    state.events.push({ type: 'suppress', side: 'enemy', faction: 'light' })
    return
  }

  if (playerLight) suppressAll(state, 'enemy')
  else if (enemyLight) suppressAll(state, 'player')
}

function steal(state: DiceCombatState, thief: Side): void {
  const victim = opposite(thief)
  const config = balance.traits.demon
  const amount = Math.floor(percentOf(state[victim].maxHp, config.hpPercent))

  state[victim].maxHp -= amount
  state[victim].hp -= amount
  state[thief].maxHp += amount
  state[thief].hp += amount
  state[thief].atk += config.atk
  const thiefDmg = state[thief].dmg
  if (thiefDmg) {
    state[thief].dmg = [thiefDmg[0] + config.atk, thiefDmg[1] + config.atk]
  }

  state.events.push({
    type: 'steal',
    to: thief,
    from: victim,
    hp: amount,
    atk: config.atk,
  })
}

function applyDemonSteal(state: DiceCombatState): void {
  if (state.demonStolen) return
  const playerDemon = hasTrait(state, 'player', 'demon')
  const enemyDemon = hasTrait(state, 'enemy', 'demon')

  if (playerDemon === enemyDemon) return
  state.demonStolen = true
  steal(state, playerDemon ? 'player' : 'enemy')
}

function rollDie(state: DiceCombatState): number {
  const cfg = balance.dice
  return 1 + Math.floor(nextRandom(state) * cfg.dieSides)
}

function rollDice(state: DiceCombatState): number[] {
  return Array.from({ length: balance.dice.diceCount }, () => rollDie(state))
}

function emptyPlacement(): (DiceActionId | null)[] {
  return Array.from({ length: balance.dice.diceCount }, () => null)
}

function actionsWithDice(
  placement: (DiceActionId | null)[],
): DiceActionId[] {
  const actions: DiceActionId[] = []
  for (const action of placement) {
    if (action !== null && !actions.includes(action)) actions.push(action)
  }
  return actions
}

export function actionDice(
  state: DiceCombatState,
  side: Side,
  action: DiceActionId,
): number[] {
  const placement = side === 'player' ? state.playerPlacement : state.enemyPlacement
  const dice = side === 'player' ? state.playerDice : state.enemyDice
  const values: number[] = []
  for (let index = 0; index < placement.length; index += 1) {
    if (placement[index] === action) {
      const value = dice[index]
      if (value !== undefined) values.push(value)
    }
  }
  return values
}

export function actionSum(
  state: DiceCombatState,
  side: Side,
  action: DiceActionId,
): number {
  return actionDice(state, side, action).reduce((sum, value) => sum + value, 0)
}

function placedAttack(
  state: DiceCombatState,
  side: Side,
): AttackActionId | null {
  const placement = side === 'player' ? state.playerPlacement : state.enemyPlacement
  for (const action of actionsWithDice(placement)) {
    if (isAttackAction(action)) return action
  }
  return null
}

function placedDefense(
  state: DiceCombatState,
  side: Side,
): DefenseActionId | null {
  const placement = side === 'player' ? state.playerPlacement : state.enemyPlacement
  for (const action of actionsWithDice(placement)) {
    if (isDefenseAction(action)) return action
  }
  return null
}

function hasDiceOnOtherAction(
  state: DiceCombatState,
  otherAction: DiceActionId,
  exceptIndex: number,
): boolean {
  for (let index = 0; index < state.playerPlacement.length; index += 1) {
    if (index !== exceptIndex && state.playerPlacement[index] === otherAction) {
      return true
    }
  }
  return false
}

function otherActionInSameSlot(action: DiceActionId): DiceActionId | null {
  const slot = ACTION_SLOT[action]
  if (slot !== 'attack' && slot !== 'defense') return null
  const alternatives = slot === 'attack' ? ATTACK_ACTIONS : DEFENSE_ACTIONS
  for (const candidate of alternatives) {
    if (candidate !== action) return candidate
  }
  return null
}

function placementCost(
  placement: (DiceActionId | null)[],
  skipIndex: number | null = null,
): number {
  const actions = new Set<DiceActionId>()
  placement.forEach((action, index) => {
    if (index !== skipIndex && action !== null) actions.add(action)
  })
  let total = 0
  for (const action of actions) total += balance.dice.cost[action]
  return total
}

function hasPlacedAction(
  placement: (DiceActionId | null)[],
  action: DiceActionId,
  skipIndex: number | null = null,
): boolean {
  return placement.some(
    (entry, index) => index !== skipIndex && entry === action,
  )
}

/**
 * Hard stamina gate (CBT-04): a card is available only if placing/moving the
 * die there keeps the total cost of distinct action cards within current
 * stamina. Moving the just-selected die frees its previous card cost.
 */
export function actionAffordable(
  state: DiceCombatState,
  action: DiceActionId,
  dieIndex: number | null = null,
): boolean {
  const cost = balance.dice.cost[action]
  if (cost === 0) return true
  const placement = state.playerPlacement
  const committed = placementCost(placement, dieIndex)
  const alreadyPlaced = hasPlacedAction(placement, action, dieIndex)
  return committed + (alreadyPlaced ? 0 : cost) <= state.stamina
}

/**
 * Places (or returns to tray) a player die. Handles slot limits, hard stamina
 * gate, focus sacrifice/reroll, and locks focus dice until the round ends.
 */
export function setDie(
  state: DiceCombatState,
  dieIndex: number,
  actionId: DiceActionId | null,
): boolean {
  if (state.phase !== 'planning' || state.winner !== null) return false
  if (dieIndex < 0 || dieIndex >= state.playerPlacement.length) return false

  const current = state.playerPlacement[dieIndex] ?? null
  // Focus dice are sacrificed and locked until the round resolves.
  if (current !== null && isFocusAction(current)) return false

  if (actionId === null) {
    state.playerPlacement[dieIndex] = null
    return true
  }

  // Ability is locked without an active faction banner and rejects dice.
  if (actionId === 'ability' && !abilityAvailable(state)) return false
  // Hard gate: unaffordable cards reject drag/click placements.
  if (!actionAffordable(state, actionId, dieIndex)) return false

  if (isFocusAction(actionId)) {
    if (state.focusUsed !== null) return false
    state.playerPlacement[dieIndex] = actionId
    state.focusUsed = actionId

    if (actionId === 'peek') {
      state.peeked = true
    } else {
      // Reroll the two remaining dice back in the tray.
      for (let index = 0; index < state.playerPlacement.length; index += 1) {
        if (index === dieIndex) continue
        state.playerDice[index] = rollDie(state)
        state.playerPlacement[index] = null
      }
      state.events.push({
        type: 'reroll',
        side: 'player',
        dice: state.playerDice.slice(),
      })
    }

    state.events.push({ type: 'focus', side: 'player', action: actionId })
    return true
  }

  const other = otherActionInSameSlot(actionId)
  if (other !== null && hasDiceOnOtherAction(state, other, dieIndex)) {
    return false
  }

  state.playerPlacement[dieIndex] = actionId
  return true
}

/** True once all dice (including a sacrificed focus die) are placed. */
export function canConfirm(state: DiceCombatState): boolean {
  if (state.phase !== 'planning' || state.winner !== null) return false
  return state.playerPlacement.every((action) => action !== null)
}

function sortedIndicesDesc(dice: number[]): number[] {
  return dice
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index)
    .map((entry) => entry.index)
}

function pickEnemyAttack(state: DiceCombatState): AttackActionId {
  return nextRandom(state) < COIN_FLIP_THRESHOLD ? 'fast' : 'power'
}

function pickEnemyDefense(state: DiceCombatState): DefenseActionId {
  return nextRandom(state) < COIN_FLIP_THRESHOLD ? 'parry' : 'dodge'
}

function enemyPlanCost(
  attack: AttackActionId | null,
  defense: DefenseActionId | null,
  attackCount: number,
): number {
  const cfg = balance.dice
  let total = 0
  if (attack && attackCount > 0) total += cfg.cost[attack]
  if (defense && attackCount < cfg.diceCount) total += cfg.cost[defense]
  return total
}

function planEnemy(state: DiceCombatState): void {
  const cfg = balance.dice
  const weights = state.enemySplitWeights
  const low =
    state.enemy.maxHp > 0 &&
    state.enemy.hp / state.enemy.maxHp < cfg.enemyLowHpRatio

  const attackOnly = Math.max(
    0,
    weights.attackOnly - (low ? cfg.enemyDefensiveShift : 0),
  )
  const attackTwo = weights.attackTwo
  const defenseTwo = weights.defenseTwo + (low ? cfg.enemyDefensiveShift : 0)
  const defenseOnly = weights.defenseOnly + (low ? cfg.enemyDefensiveShift : 0)
  const total = attackOnly + attackTwo + defenseTwo + defenseOnly

  let attackCount: number
  let hasAttack: boolean
  let hasDefense: boolean
  const roll = nextRandom(state) * total
  if (roll < attackOnly) {
    attackCount = cfg.diceCount
    hasAttack = true
    hasDefense = false
  } else if (roll < attackOnly + attackTwo) {
    attackCount = cfg.diceCount - 1
    hasAttack = true
    hasDefense = true
  } else if (roll < attackOnly + attackTwo + defenseTwo) {
    attackCount = 1
    hasAttack = true
    hasDefense = true
  } else {
    attackCount = 0
    hasAttack = false
    hasDefense = true
  }

  let attack = hasAttack ? pickEnemyAttack(state) : null
  let defense = hasDefense ? pickEnemyDefense(state) : null
  let recovery = false

  // Enemy has its own stamina meter (CBT-06) and follows the same hard gate:
  // it never plans a card above current stamina. If the chosen combination is
  // too expensive, it tries a cheaper attack/defense, then attack/defense with
  // the spare dice on recovery, and finally an all-in recovery turn.
  const budget = state.enemyStamina
  if (enemyPlanCost(attack, defense, attackCount) > budget) {
    const originalAttackCount = attackCount
    const attackOptions: (AttackActionId | null)[] = hasAttack
      ? [attack, attack === 'fast' ? 'power' : 'fast', null]
      : [null]
    const defenseChoices: (DefenseActionId | 'recovery' | null)[] = hasDefense
      ? [defense, 'recovery', null]
      : ['recovery', null]
    let chosenAttack: AttackActionId | null = null
    let chosenDefense: DefenseActionId | null = null
    let chosenRecovery = false
    let chosenAttackCount = 0
    search: for (const candidateAttack of attackOptions) {
      for (const candidateDefense of defenseChoices) {
        const candidateRecovery = candidateDefense === 'recovery'
        const defenseAction = candidateRecovery ? null : candidateDefense
        const candidateCount =
          candidateAttack === null
            ? 0
            : defenseAction === null && !candidateRecovery
              ? cfg.diceCount
              : originalAttackCount
        if (
          enemyPlanCost(candidateAttack, defenseAction, candidateCount) <=
          budget
        ) {
          chosenAttack = candidateAttack
          chosenDefense = defenseAction
          chosenRecovery = candidateRecovery
          chosenAttackCount = candidateCount
          break search
        }
      }
    }
    attack = chosenAttack
    defense = chosenDefense
    recovery = chosenRecovery
    attackCount = chosenAttackCount
    hasAttack = attack !== null
    hasDefense = defense !== null
  }

  const order = sortedIndicesDesc(state.enemyDice)
  const placement = emptyPlacement()
  const filler: DiceActionId | null = recovery ? 'recovery' : defense

  order.forEach((dieIndex, position) => {
    if (position < attackCount) {
      placement[dieIndex] = attack
    } else {
      placement[dieIndex] = filler
    }
  })

  state.enemyPlacement = placement
  const attackSum = attack ? actionSum(state, 'enemy', attack) : 0
  const defenseSum = defense ? actionSum(state, 'enemy', defense) : 0
  const recoveryCount = recovery
    ? actionDice(state, 'enemy', 'recovery').length
    : 0
  // Recovery intent shows the stamina gain (1/2/3 dice = +1/+3/+5), not the
  // dice sum: the gain depends only on how many dice land on the card.
  const recoverySum = recovery
    ? (cfg.recoveryGain[recoveryCount - 1] ?? 0)
    : 0
  const cardCount =
    (hasAttack ? 1 : 0) + (hasDefense ? 1 : 0) + (recovery ? 1 : 0)
  const split = cardCount > 1
  const totalSum = state.enemyDice.reduce((total, value) => total + value, 0)
  const spread = cfg.telegraphSpread
  // All-in (a single card, including all-in recovery) is fully determined by
  // the visible dice, so its telegraph is exact. A hidden split is bracketed
  // ±spread around the real sum; peek/reveal later replaces it with the exact
  // value in the view.
  const bracket = (sum: number): [number, number] => {
    if (!split) return [sum, sum]
    return [Math.max(0, sum - spread), Math.min(totalSum, sum + spread)]
  }
  let recoveryRange: [number, number] | null = null
  if (recovery) {
    const otherCards = (hasAttack ? 1 : 0) + (hasDefense ? 1 : 0)
    const minCount = 1
    const maxCount = Math.max(minCount, cfg.diceCount - otherCards)
    if (split && maxCount > minCount) {
      recoveryRange = [
        cfg.recoveryGain[minCount - 1] ?? 0,
        cfg.recoveryGain[maxCount - 1] ?? 0,
      ]
    } else {
      recoveryRange = [recoverySum, recoverySum]
    }
  }
  state.intent = {
    attack,
    defense,
    recovery,
    attackRange: hasAttack ? bracket(attackSum) : null,
    defenseRange: hasDefense ? bracket(defenseSum) : null,
    recoveryRange,
    attackSum,
    defenseSum,
    recoverySum,
    stunned: false,
  }
}

function startRound(state: DiceCombatState): void {
  state.round += 1
  state.phase = 'planning'
  state.revealed = false
  state.focusUsed = null
  state.peeked = false
  state.playerDice = rollDice(state)
  state.enemyDice = rollDice(state)
  state.playerPlacement = emptyPlacement()
  state.enemyPlacement = emptyPlacement()
  state.enemyStunned = state.stunPending
  state.stunPending = false

  if (state.enemyStunned) {
    state.intent = {
      attack: null,
      defense: null,
      recovery: false,
      attackRange: null,
      defenseRange: null,
      recoveryRange: null,
      attackSum: 0,
      defenseSum: 0,
      recoverySum: 0,
      stunned: true,
    }
  } else {
    planEnemy(state)
  }

  state.events.push({ type: 'roundStart', round: state.round })
  state.events.push({ type: 'roll', side: 'player', dice: state.playerDice.slice() })
  state.events.push({ type: 'roll', side: 'enemy', dice: state.enemyDice.slice() })
  state.events.push({ type: 'intent', intent: { ...state.intent } })
}

export function createDiceCombat(
  player: Combatant,
  enemy: Combatant,
  options: DiceCombatOptions = {},
): DiceCombatState {
  const seed = options.seed ?? balance.combat.defaultSeed
  const playerSpeed = combatSpeed(player)
  const enemySpeed = combatSpeed(enemy)

  const traitsDisabled = options.traitsDisabled ?? false
  const state: DiceCombatState = {
    seed,
    rngSeed: seed,
    round: 0,
    phase: 'planning',
    player: cloneCombatant(player),
    enemy: cloneCombatant(enemy),
    traits: {
      player: traitsDisabled ? [] : dedupe(options.playerTraits ?? []),
      enemy: traitsDisabled ? [] : dedupe(options.enemyTraits ?? []),
    },
    artifacts: {
      player: options.playerArtifacts ?? [],
      enemy: options.enemyArtifacts ?? [],
    },
    enemySplitWeights: options.enemySplitWeights ?? balance.dice.enemySplitWeights,
    traitsDisabled,
    revived: { player: false, enemy: false },
    dead: { player: false, enemy: false },
    stats: {
      player: { dealt: 0, effective: 0, taken: 0 },
      enemy: { dealt: 0, effective: 0, taken: 0 },
    },
    initiative: { first: 'player', playerSpeed, enemySpeed },
    playerDice: [],
    enemyDice: [],
    playerPlacement: [],
    enemyPlacement: [],
    intent: {
      attack: null,
      defense: null,
      recovery: false,
      attackRange: null,
      defenseRange: null,
      recoveryRange: null,
      attackSum: 0,
      defenseSum: 0,
      recoverySum: 0,
      stunned: false,
    },
    revealed: false,
    peeked: false,
    focusUsed: null,
    stamina: Math.max(
      0,
      Math.min(balance.dice.maxStamina, options.playerStamina ?? balance.dice.maxStamina),
    ),
    maxStamina: balance.dice.maxStamina,
    enemyStamina: balance.dice.maxStamina,
    enemyMaxStamina: balance.dice.maxStamina,
    breakMeter: 0,
    enemyStunned: false,
    stunPending: false,
    doubleNextHit: false,
    demonStolen: false,
    winner: null,
    events: [],
    resolveStart: 0,
  }

  if (playerSpeed === enemySpeed) {
    const roll = nextRandom(state)
    const first: Side = roll >= COIN_FLIP_THRESHOLD ? 'player' : 'enemy'
    state.initiative = {
      first,
      playerSpeed,
      enemySpeed,
      tieBreak: 'coinFlip',
      roll,
    }
  } else {
    state.initiative = {
      first: playerSpeed > enemySpeed ? 'player' : 'enemy',
      playerSpeed,
      enemySpeed,
    }
  }

  state.events.push({ type: 'combatStart' })
  state.events.push({ type: 'initiative', ...state.initiative })

  applyLight(state)
  applyDemonSteal(state)
  startRound(state)

  return state
}

/**
 * Swaps the player combatant mid-duel (tournament active-fighter swap, CBT-05):
 * keeps the enemy, round, dice placement and Break, replaces the fighter with
 * its fresh stats/HP and optional carried stamina, and recomputes initiative
 * from the new speeds (tie stays a seeded coin flip).
 */
export function replacePlayerCombatant(
  state: DiceCombatState,
  combatant: Combatant,
  stamina?: number,
): void {
  state.player = cloneCombatant(combatant)
  if (stamina !== undefined) {
    state.stamina = Math.max(0, Math.min(state.maxStamina, stamina))
  }
  const playerSpeed = combatSpeed(state.player)
  const enemySpeed = combatSpeed(state.enemy)
  if (playerSpeed === enemySpeed) {
    const roll = nextRandom(state)
    const first: Side = roll >= COIN_FLIP_THRESHOLD ? 'player' : 'enemy'
    state.initiative = {
      first,
      playerSpeed,
      enemySpeed,
      tieBreak: 'coinFlip',
      roll,
    }
  } else {
    state.initiative = {
      first: playerSpeed > enemySpeed ? 'player' : 'enemy',
      playerSpeed,
      enemySpeed,
    }
  }
}

function hordeBonus(state: DiceCombatState, side: Side): number {
  if (!hasTrait(state, side, 'horde')) return 0
  const config = balance.traits.horde
  const combatant = state[side]
  const missingHp = combatant.maxHp - Math.max(combatant.hp, 0)
  const missingPercent = percentRatio(missingHp, combatant.maxHp)
  const steps = Math.floor(missingPercent / config.missingStepPercent)
  return steps * config.atkPerMissingStep
}

function randomWeaponValue(state: DiceCombatState, side: Side): number {
  const combatant = state[side]
  const range = combatant.dmg
  if (!range) return combatant.atk
  const [min, max] = range
  const span = max - min + 1
  return min + Math.floor(nextRandom(state) * span)
}

function resolveSideDeath(state: DiceCombatState, side: Side): void {
  if (state.dead[side]) return
  if (state[side].hp > 0) return

  if (hasTrait(state, side, 'darkness') && !state.revived[side]) {
    state.revived[side] = true
    const hp = Math.floor(
      percentOf(state[side].maxHp, balance.traits.darkness.hpPercent),
    )
    state[side].hp = hp
    state.events.push({ type: 'revive', side, hp })
    return
  }

  state.dead[side] = true
  state[side].hp = 0
  state.events.push({ type: 'death', side })
}

function applyPreparedDamage(
  state: DiceCombatState,
  src: Side,
  dst: Side,
  rawDamage: number,
  kind: 'hit' | 'riposte',
  partial = false,
): void {
  const damage = Math.max(0, Math.floor(rawDamage))
  const effective = Math.min(damage, Math.max(state[dst].hp, 0))
  state[dst].hp -= effective
  state.stats[src].dealt += damage
  state.stats[src].effective += effective
  state.stats[dst].taken += effective

  state.events.push(
    kind === 'riposte'
      ? { type: 'riposte', src, dst, dmg: damage, eff: effective }
      : {
          type: 'hit',
          src,
          dst,
          dmg: damage,
          eff: effective,
          ...(partial ? { partial: true } : {}),
        },
  )

  const reflect = reflectDamage(effective, state.artifacts[dst])
  if (reflect > 0) {
    const reflectEffective = Math.min(reflect, Math.max(state[src].hp, 0))
    state[src].hp -= reflectEffective
    state.stats[dst].dealt += reflect
    state.stats[dst].effective += reflectEffective
    state.stats[src].taken += reflectEffective
    state.events.push({
      type: 'thorns',
      src: dst,
      dst: src,
      dmg: reflect,
      eff: reflectEffective,
    })
  }

  resolveSideDeath(state, dst)
  if (!state.dead[dst]) resolveSideDeath(state, src)
  else resolveSideDeath(state, src)
}

interface RoundPlan {
  playerAttack: AttackActionId | null
  playerDefense: DefenseActionId | null
  enemyAttack: AttackActionId | null
  enemyDefense: DefenseActionId | null
  abilityActive: boolean
  abilityBonus: number
}

interface ResolveContext {
  plan: RoundPlan
}

function resolveAttack(
  state: DiceCombatState,
  attacker: Side,
  ctx: ResolveContext,
): void {
  if (state.winner !== null) return
  const defender = opposite(attacker)
  if (state.dead[attacker] || state[attacker].hp <= 0) return

  const attackAction =
    attacker === 'player' ? ctx.plan.playerAttack : ctx.plan.enemyAttack
  if (!attackAction) return

  const attackSum = actionSum(state, attacker, attackAction)
  const defenseAction =
    defender === 'player' ? ctx.plan.playerDefense : ctx.plan.enemyDefense
  const defenseSum = defenseAction ? actionSum(state, defender, defenseAction) : 0
  const canCounter =
    defenseAction !== null &&
    !state.dead[defender] &&
    state[defender].hp > 0 &&
    counters(defenseAction, attackAction)

  if (canCounter && defenseAction) {
    const net = Math.max(0, attackSum - defenseSum)
    const blocked = defenseSum > attackSum
    state.events.push({
      type: 'counter',
      side: defender,
      action: defenseAction,
      attack: attackAction,
      sum: defenseSum,
      attackSum,
      net,
      blocked,
    })
    state.events.push({
      type: 'attack',
      side: attacker,
      action: attackAction,
      sum: attackSum,
      countered: true,
      net,
    })

    // Only a strict defense advantage is a full block: no incoming damage and
    // +1 Break. Defense cards never deal return damage. A correct counter with
    // defenseSum <= attackSum only reduces the incoming damage to net; it grants
    // no Break.
    if (blocked) {
      if (defender === 'player') {
        state.breakMeter += 1
        state.events.push({ type: 'break', side: 'player', value: state.breakMeter })
        if (state.breakMeter >= balance.dice.breakThreshold) {
          state.breakMeter = 0
          if (!state.dead.enemy) {
            state.stunPending = true
            state.doubleNextHit = true
            state.events.push({ type: 'stun', side: 'enemy' })
          }
        }
      }
      return
    }
  } else {
    state.events.push({
      type: 'attack',
      side: attacker,
      action: attackAction,
      sum: attackSum,
      countered: false,
    })
  }

  // Wrong/missing defense takes full attackSum; a partial correct counter
  // reduces the dice factor to net = attackSum - defenseSum.
  const damageDice = canCounter ? Math.max(0, attackSum - defenseSum) : attackSum
  let damage =
    damageDice *
    randomWeaponValue(state, attacker) *
    multiplier(state[attacker].cls, state[defender].cls)
  damage += hordeBonus(state, attacker)

  if (attacker === 'player') {
    damage += ctx.plan.abilityBonus
    if (state.doubleNextHit) {
      damage *= balance.dice.doubleHitMultiplier
      state.doubleNextHit = false
    }
  }

  applyPreparedDamage(state, attacker, defender, damage, 'hit', canCounter)
}

function finishCombat(state: DiceCombatState, winner: Side): void {
  state.winner = winner
  state.phase = 'finished'
  state.events.push({
    type: 'combatEnd',
    winner,
    stats: {
      player: { ...state.stats.player },
      enemy: { ...state.stats.enemy },
    },
  })
}

function checkWinner(state: DiceCombatState): void {
  if (state.winner !== null) return
  resolveSideDeath(state, 'enemy')
  resolveSideDeath(state, 'player')
  if (state.dead.enemy || state.enemy.hp <= 0) {
    finishCombat(state, 'player')
  } else if (state.dead.player || state.player.hp <= 0) {
    finishCombat(state, 'enemy')
  }
}

/**
 * Resolves the confirmed round: reveals enemy placement, pays stamina, then
 * resolves strikes in initiative order (Break/thorns/revive included).
 */
export function resolveRound(state: DiceCombatState): boolean {
  if (!canConfirm(state)) return false

  state.phase = 'resolved'
  state.resolveStart = state.events.length
  state.revealed = true

  state.events.push({
    type: 'reveal',
    side: 'enemy',
    placement: state.enemyPlacement.slice(),
  })

  const playerActions = actionsWithDice(state.playerPlacement)
  const playerAttack = placedAttack(state, 'player')
  const playerDefense = placedDefense(state, 'player')

  const recoveryCount = actionDice(state, 'player', 'recovery').length
  const recoveryGain = balance.dice.recoveryGain[recoveryCount - 1] ?? 0
  if (recoveryGain > 0) {
    state.stamina = Math.min(state.maxStamina, state.stamina + recoveryGain)
    state.events.push({ type: 'recovery', side: 'player', gain: recoveryGain })
  }

  const enemyActions = state.enemyStunned
    ? []
    : actionsWithDice(state.enemyPlacement)
  const enemyRecoveryCount = enemyActions.includes('recovery')
    ? actionDice(state, 'enemy', 'recovery').length
    : 0
  const enemyRecoveryGain = balance.dice.recoveryGain[enemyRecoveryCount - 1] ?? 0
  if (enemyRecoveryGain > 0) {
    state.enemyStamina = Math.min(
      state.enemyMaxStamina,
      state.enemyStamina + enemyRecoveryGain,
    )
    state.events.push({ type: 'recovery', side: 'enemy', gain: enemyRecoveryGain })
  }

  let totalCost = 0
  for (const action of playerActions) {
    totalCost += balance.dice.cost[action]
  }
  const hasAbility = playerActions.includes('ability')
  const abilityActive = hasAbility && abilityAvailable(state)
  state.stamina = Math.max(0, state.stamina - totalCost)
  state.events.push({ type: 'stamina', side: 'player', value: state.stamina })

  // Enemy pays for its own cards from its stamina meter. The planner respects
  // the gate; if a stale/crafted save planned something unaffordable, block
  // the most expensive card and report it instead of applying it for free.
  let enemyCost = 0
  for (const action of enemyActions) {
    enemyCost += balance.dice.cost[action]
  }
  if (enemyCost > state.enemyStamina) {
    const byCost = enemyActions
      .slice()
      .sort((a, b) => balance.dice.cost[b] - balance.dice.cost[a])
    for (const action of byCost) {
      if (enemyCost <= state.enemyStamina) break
      const cost = balance.dice.cost[action]
      if (cost <= 0) continue
      state.enemyPlacement = state.enemyPlacement.map((entry) =>
        entry === action ? null : entry,
      )
      enemyCost -= cost
      state.events.push({ type: 'enemyBlocked', action })
    }
  }
  state.enemyStamina = Math.max(0, state.enemyStamina - enemyCost)
  state.events.push({ type: 'stamina', side: 'enemy', value: state.enemyStamina })

  const enemyAttack = state.enemyStunned ? null : placedAttack(state, 'enemy')
  const enemyDefense = state.enemyStunned ? null : placedDefense(state, 'enemy')

  let abilityBonus = 0
  if (hasAbility) {
    const faction = state.player.faction
    const active = abilityActive && hasTrait(state, 'player', faction)
    state.events.push({
      type: 'ability',
      side: 'player',
      faction,
      active,
    })
    if (active) {
      if (faction === 'horde') abilityBonus += hordeBonus(state, 'player')
      if (faction === 'demon') applyDemonSteal(state)
      if (faction === 'light') suppressAll(state, 'enemy')
    }
  }

  const ctx: ResolveContext = {
    plan: {
      playerAttack,
      playerDefense,
      enemyAttack,
      enemyDefense,
      abilityActive,
      abilityBonus,
    },
  }

  resolveAttack(state, state.initiative.first, ctx)
  if (state.winner === null) {
    resolveAttack(state, opposite(state.initiative.first), ctx)
  }

  checkWinner(state)
  if (state.winner === null) {
    state.phase = 'resolved'
    state.enemyStunned = false
  }
  return true
}

/** Advances from a resolved round into the next planning round. */
export function advanceDiceRound(state: DiceCombatState): boolean {
  if (state.winner !== null || state.phase !== 'resolved') return false
  startRound(state)
  return true
}

/** Exact enemy power for a card; only meaningful after peek or reveal. */
export function enemyPower(
  state: DiceCombatState,
  slot: 'attack' | 'defense' | 'recovery',
): number {
  if (slot === 'attack') {
    return state.intent.attack
      ? actionSum(state, 'enemy', state.intent.attack)
      : 0
  }
  if (slot === 'defense') {
    return state.intent.defense
      ? actionSum(state, 'enemy', state.intent.defense)
      : 0
  }
  if (!state.intent.recovery) return 0
  return (
    balance.dice.recoveryGain[actionDice(state, 'enemy', 'recovery').length - 1] ??
    0
  )
}

export interface DamagePreview {
  countered: boolean
  min: number
  max: number
}

function statDamageRange(
  state: DiceCombatState,
  src: Side,
  dst: Side,
  diceSum: number,
): [number, number] {
  const combatant = state[src]
  const [lo, hi] = combatant.dmg ?? [combatant.atk, combatant.atk]
  const mult = multiplier(combatant.cls, state[dst].cls)
  const bonus = hordeBonus(state, src)
  return [
    Math.floor((diceSum * lo * mult + bonus)),
    Math.floor((diceSum * hi * mult + bonus)),
  ]
}

export interface DefensePreview {
  /** True when the selected defense card is the correct counter type. */
  correct: boolean
  /** True only when defenseSum is strictly above the attack bound. */
  blocked: boolean
  /** Net damage range that gets through (after weapon/matrix, before stamina/Break). */
  netMin: number
  netMax: number
  /** Kept for compatibility; defense cards deal no return damage (always 0). */
  riposteMin: number
  riposteMax: number
}

/** Attack bound used by previews: exact after reveal/peek, otherwise the intent range. */
function intentAttackBounds(state: DiceCombatState): [number, number] {
  if (!state.intent.attack) return [0, 0]
  if (state.revealed || state.peeked) {
    const exact = enemyPower(state, 'attack')
    return [exact, exact]
  }
  return state.intent.attackRange ?? [0, 0]
}

/** Defense bound used by previews: exact after reveal/peek, otherwise the intent range. */
function intentDefenseBounds(state: DiceCombatState): [number, number] {
  if (!state.intent.defense) return [0, 0]
  if (state.revealed || state.peeked) {
    const exact = enemyPower(state, 'defense')
    return [exact, exact]
  }
  return state.intent.defenseRange ?? [0, 0]
}

/**
 * Live effective preview for a player attack card. The single range already
 * includes enemy contest defense (net = attackSum - defenseSum when the enemy
 * defense card is the correct counter) and Break ×2. `countered` means the
 * enemy defense fully blocks the attack across the visible range.
 */
export function previewAttack(
  state: DiceCombatState,
  action: AttackActionId,
): DamagePreview {
  const sum = actionSum(state, 'player', action)
  if (sum <= 0) return { countered: false, min: 0, max: 0 }
  const factor = state.doubleNextHit ? balance.dice.doubleHitMultiplier : 1
  const enemyDefense = state.intent.defense
  const enemyCounters = enemyDefense !== null && counters(enemyDefense, action)

  if (!enemyCounters) {
    const [baseMin, baseMax] = statDamageRange(state, 'player', 'enemy', sum)
    return {
      countered: false,
      min: Math.floor(baseMin * factor),
      max: Math.floor(baseMax * factor),
    }
  }

  const [defLo, defHi] = intentDefenseBounds(state)
  const netLo = Math.max(0, sum - defHi)
  const netHi = Math.max(0, sum - defLo)
  const minBase = statDamageRange(state, 'player', 'enemy', netLo)[0]
  const maxBase = statDamageRange(state, 'player', 'enemy', netHi)[1]
  if (netHi <= 0 && minBase <= 0) return { countered: true, min: 0, max: 0 }
  return {
    countered: false,
    min: Math.floor(minBase * factor),
    max: Math.floor(maxBase * factor),
  }
}

/**
 * Live preview for a player defense card: raw net range against the enemy
 * attack intent. A full block (no incoming damage) is shown only when
 * defenseSum is strictly above the visible attack upper bound (or exact value).
 * Defense cards deal no return damage, so the legacy riposte ranges stay 0.
 */
export function previewDefense(
  state: DiceCombatState,
  action: DefenseActionId,
): DefensePreview {
  const enemyAttack = state.intent.attack
  const correct = enemyAttack !== null && counters(action, enemyAttack)
  if (!correct) {
    return {
      correct: false,
      blocked: false,
      netMin: 0,
      netMax: 0,
      riposteMin: 0,
      riposteMax: 0,
    }
  }
  const defenseSum = actionSum(state, 'player', action)
  const [attackLo, attackHi] = intentAttackBounds(state)
  const netLo = Math.max(0, attackLo - defenseSum)
  const netHi = Math.max(0, attackHi - defenseSum)
  const netMin = statDamageRange(state, 'enemy', 'player', netLo)[0]
  const netMax = statDamageRange(state, 'enemy', 'player', netHi)[1]
  const blocked = defenseSum > attackHi

  return {
    correct: true,
    blocked,
    netMin,
    netMax,
    riposteMin: 0,
    riposteMax: 0,
  }
}

/** Legacy helper; defense cards no longer deal riposte damage. */
export function previewRiposte(
  state: DiceCombatState,
  action: DefenseActionId,
): DamagePreview {
  const preview = previewDefense(state, action)
  if (!preview.correct || !preview.blocked) {
    return { countered: false, min: 0, max: 0 }
  }
  return {
    countered: true,
    min: preview.riposteMin,
    max: preview.riposteMax,
  }
}

/** Simple deterministic policy used by the balance simulation and smoke tests. */
export function autoPlacePlayer(state: DiceCombatState): void {
  if (state.phase !== 'planning') return
  const cfg = balance.dice
  const intent = state.intent

  const correctDefense: DefenseActionId | null =
    intent.attack && !state.enemyStunned ? COUNTER_ACTION[intent.attack] : null

  // Pick the attack type that the visible enemy defense does not counter.
  const preferredAttack: AttackActionId = intent.defense
    ? ATTACK_AGAINST_DEFENSE[intent.defense]
    : 'power'
  const alternateAttack: AttackActionId =
    preferredAttack === 'fast' ? 'power' : 'fast'

  // Respect the hard stamina gate: never plan a card above current stamina.
  let attack: AttackActionId | null = null
  if (cfg.cost[preferredAttack] <= state.stamina) {
    attack = preferredAttack
  } else if (cfg.cost[alternateAttack] <= state.stamina) {
    attack = alternateAttack
  }

  const useDefense =
    attack !== null &&
    correctDefense !== null &&
    cfg.cost[attack] + cfg.cost[correctDefense] <= state.stamina

  const order = sortedIndicesDesc(state.playerDice)
  let cursor = 0
  const place = (action: DiceActionId, count: number): void => {
    for (let i = 0; i < count && cursor < order.length; i += 1) {
      const dieIndex = order[cursor]
      cursor += 1
      if (dieIndex === undefined) continue
      if (!setDie(state, dieIndex, action)) {
        setDie(state, dieIndex, 'recovery')
      }
    }
  }

  if (attack === null) {
    place('recovery', cfg.diceCount)
    return
  }
  const defenseDice = useDefense ? 1 : 0
  place(attack, cfg.diceCount - defenseDice)
  if (useDefense && correctDefense) place(correctDefense, 1)
  // Fill any leftovers into recovery (cost 0, always available).
  while (cursor < order.length) {
    const dieIndex = order[cursor]
    cursor += 1
    if (dieIndex !== undefined) setDie(state, dieIndex, 'recovery')
  }
}

/** Runs a full duel with the auto policy; used by `tools/sim.ts`. */
export function autoPlayDiceDuel(state: DiceCombatState): DiceCombatState {
  while (state.winner === null) {
    if (state.phase === 'resolved') {
      advanceDiceRound(state)
      continue
    }
    autoPlacePlayer(state)
    if (!resolveRound(state)) {
      // Guarantee progress even if the heuristic could not place every die.
      for (let index = 0; index < state.playerPlacement.length; index += 1) {
        if (state.playerPlacement[index] === null) {
          setDie(state, index, 'recovery')
        }
      }
      if (!canConfirm(state)) return state
      resolveRound(state)
    }
  }
  return state
}
