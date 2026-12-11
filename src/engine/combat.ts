import { reflectDamage, type ArtifactLoadout } from './artifacts.ts'
import { balance } from './balance.ts'
import { multiplier } from './matrix.ts'
import { percentOf, percentRatio } from './percent.ts'
import { mulberry32Step, COIN_FLIP_THRESHOLD } from './rng.ts'
import type { CombatClass, Faction } from './types.ts'

export type Side = 'player' | 'enemy'

export interface Combatant {
  cardId: string
  faction: Faction
  cls: CombatClass
  atk: number
  maxHp: number
  hp: number
  /** Inclusive random damage range; fixed mode and missing ranges use `atk`. */
  dmg?: [number, number]
  /** Card level, used for initiative. Missing levels are treated as level 1. */
  level?: number
  /** Explicit initiative speed from factionBalance; falls back to class speed. */
  speed?: number
}

/** Effective initiative speed: explicit card speed, else class base + level growth. */
export function combatSpeed(
  combatant: Pick<Combatant, 'cls' | 'level' | 'speed'>,
): number {
  if (combatant.speed !== undefined) return combatant.speed
  const level = combatant.level ?? 1
  return balance.combat.classSpeed[combatant.cls] + (level - 1)
}

export interface CombatStats {
  dealt: number
  effective: number
  taken: number
}

export type CombatEvent =
  | { type: 'combatStart' }
  | {
      type: 'initiative'
      first: Side
      playerSpeed: number
      enemySpeed: number
      /** Present when speeds are equal: seeded coin flip decided initiative. */
      tieBreak?: 'coinFlip'
      /** Uniform roll in [0,1) used by the coin flip. */
      roll?: number
    }
  | { type: 'suppress'; side: Side; faction: Faction }
  | { type: 'steal'; to: Side; from: Side; hp: number; atk: number }
  | {
      type: 'hit'
      src: Side
      dst: Side
      dmg: number
      eff: number
      evade: boolean
      crit: boolean
    }
  | { type: 'thorns'; src: Side; dst: Side; dmg: number; eff: number }
  | { type: 'revive'; side: Side; hp: number }
  | { type: 'death'; side: Side }
  | { type: 'combatEnd'; winner: Side; stats: Record<Side, CombatStats> }

/**
 * Vitality and sharpening are pre-combat effects: the run layer must apply them
 * with `applyPreCombat` before building the combat. The engine only needs the
 * loadout for thorns, which act inside the tick loop.
 */
export interface CombatOptions {
  seed?: number
  playerTraits?: Faction[]
  enemyTraits?: Faction[]
  playerArtifacts?: ArtifactLoadout
  enemyArtifacts?: ArtifactLoadout
}

export interface CombatState {
  seed: number
  rngSeed: number
  tick: number
  /** Next side to strike. Optional for pre-C-01 saves, whose fights ended. */
  turn?: Side
  player: Combatant
  enemy: Combatant
  traits: Record<Side, Faction[]>
  artifacts: Record<Side, ArtifactLoadout>
  revived: Record<Side, boolean>
  dead: Record<Side, boolean>
  stats: Record<Side, CombatStats>
  events: CombatEvent[]
  winner: Side | null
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

function without(factions: Faction[], faction: Faction): Faction[] {
  return factions.filter((item) => item !== faction)
}

function hasTrait(state: CombatState, side: Side, faction: Faction): boolean {
  return state.traits[side].includes(faction)
}

function applyLight(state: CombatState): void {
  const playerLight = hasTrait(state, 'player', 'light')
  const enemyLight = hasTrait(state, 'enemy', 'light')

  if (playerLight && enemyLight) {
    state.traits.player = without(state.traits.player, 'light')
    state.traits.enemy = without(state.traits.enemy, 'light')
    state.events.push({ type: 'suppress', side: 'player', faction: 'light' })
    state.events.push({ type: 'suppress', side: 'enemy', faction: 'light' })
    return
  }

  if (playerLight) suppressAll(state, 'enemy')
  else if (enemyLight) suppressAll(state, 'player')
}

function suppressAll(state: CombatState, side: Side): void {
  for (const faction of state.traits[side]) {
    state.events.push({ type: 'suppress', side, faction })
  }
  state.traits[side] = []
}

function applyDemonSteal(state: CombatState): void {
  const playerDemon = hasTrait(state, 'player', 'demon')
  const enemyDemon = hasTrait(state, 'enemy', 'demon')

  if (playerDemon === enemyDemon) return
  steal(state, playerDemon ? 'player' : 'enemy')
}

function steal(state: CombatState, thief: Side): void {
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

  state.events.push({ type: 'steal', to: thief, from: victim, hp: amount, atk: config.atk })
}

function effectiveAtk(state: CombatState, side: Side): number {
  const combatant = state[side]
  if (!hasTrait(state, side, 'horde')) return combatant.atk

  const config = balance.traits.horde
  const missingHp = combatant.maxHp - Math.max(combatant.hp, 0)
  const missingPercent = percentRatio(missingHp, combatant.maxHp)
  const steps = Math.floor(missingPercent / config.missingStepPercent)

  return combatant.atk + steps * config.atkPerMissingStep
}

function attackOf(state: CombatState, side: Side): number {
  const attacker = state[side]
  if (balance.combat.damageMode !== 'random' || !attacker.dmg) {
    return effectiveAtk(state, side)
  }

  const [min, max] = attacker.dmg
  const span = max - min + 1
  const roll = min + Math.floor(nextRandom(state) * span)
  // Horde and other attack modifiers still apply on top of the random roll.
  const attackBonus = effectiveAtk(state, side) - attacker.atk
  return roll + attackBonus
}

function damageOf(state: CombatState, side: Side): number {
  const attacker = state[side]
  const defender = state[opposite(side)]
  return Math.floor(attackOf(state, side) * multiplier(attacker.cls, defender.cls))
}

function resolveSide(state: CombatState, side: Side): void {
  if (state.dead[side]) return
  if (state[side].hp > 0) return

  if (hasTrait(state, side, 'darkness') && !state.revived[side]) {
    state.revived[side] = true
    const hp = Math.floor(percentOf(state[side].maxHp, balance.traits.darkness.hpPercent))
    state[side].hp = hp
    state.events.push({ type: 'revive', side, hp })
    return
  }

  state.dead[side] = true
  state.events.push({ type: 'death', side })
}

function finish(state: CombatState, winner: Side): void {
  state.winner = winner
  state.events.push({
    type: 'combatEnd',
    winner,
    stats: {
      player: { ...state.stats.player },
      enemy: { ...state.stats.enemy },
    },
  })
}

function resolveDeaths(state: CombatState): void {
  if (state.winner) return

  resolveSide(state, 'enemy')
  resolveSide(state, 'player')

  if (state.dead.enemy) finish(state, 'player')
  else if (state.dead.player) finish(state, 'enemy')
}

export function createCombat(
  player: Combatant,
  enemy: Combatant,
  options: CombatOptions = {},
): CombatState {
  const seed = options.seed ?? balance.combat.defaultSeed
  const playerSpeed = combatSpeed(player)
  const enemySpeed = combatSpeed(enemy)
  // Faster side strikes first; equal speed is a seeded coin flip from the
  // combat RNG. The roll maps [0.5, 1) to the player so the existing default
  // seed keeps its historical opening side while remaining 50/50 over seeds.
  const tied = playerSpeed === enemySpeed
  const first: Side = enemySpeed > playerSpeed ? 'enemy' : 'player'
  const state: CombatState = {
    seed,
    rngSeed: seed,
    tick: 0,
    turn: first,
    player: cloneCombatant(player),
    enemy: cloneCombatant(enemy),
    traits: {
      player: dedupe(options.playerTraits ?? []),
      enemy: dedupe(options.enemyTraits ?? []),
    },
    artifacts: {
      player: options.playerArtifacts ?? [],
      enemy: options.enemyArtifacts ?? [],
    },
    revived: { player: false, enemy: false },
    dead: { player: false, enemy: false },
    stats: {
      player: { dealt: 0, effective: 0, taken: 0 },
      enemy: { dealt: 0, effective: 0, taken: 0 },
    },
    events: [],
    winner: null,
  }

  state.events.push({ type: 'combatStart' })

  if (tied) {
    const roll = nextRandom(state)
    const coinFirst: Side = roll >= COIN_FLIP_THRESHOLD ? 'player' : 'enemy'
    state.turn = coinFirst
    state.events.push({
      type: 'initiative',
      first: coinFirst,
      playerSpeed,
      enemySpeed,
      tieBreak: 'coinFlip',
      roll,
    })
  } else {
    state.events.push({ type: 'initiative', first, playerSpeed, enemySpeed })
  }

  applyLight(state)
  applyDemonSteal(state)
  resolveDeaths(state)

  return state
}

function strikeDeaths(state: CombatState, attacker: Side, defender: Side): void {
  resolveSide(state, defender)
  if (state.dead[defender]) {
    finish(state, attacker)
    return
  }

  resolveSide(state, attacker)
  if (state.dead[attacker]) finish(state, defender)
}

export function tick(state: CombatState): void {
  if (state.winner) return

  state.tick += 1

  const attacker: Side = state.turn ?? 'player'
  const defender = opposite(attacker)
  const damage = damageOf(state, attacker)
  const effective = Math.min(damage, Math.max(state[defender].hp, 0))

  state[defender].hp -= effective

  state.stats[attacker].dealt += damage
  state.stats[attacker].effective += effective
  state.stats[defender].taken += effective

  state.events.push({
    type: 'hit',
    src: attacker,
    dst: defender,
    dmg: damage,
    eff: effective,
    evade: false,
    crit: false,
  })

  // Thorns belong to the side that was struck and answer immediately.
  const reflect = reflectDamage(effective, state.artifacts[defender])
  const reflectEffective = Math.min(reflect, Math.max(state[attacker].hp, 0))

  if (reflect > 0) {
    state[attacker].hp -= reflectEffective
    state.stats[defender].dealt += reflect
    state.stats[defender].effective += reflectEffective
    state.stats[attacker].taken += reflectEffective
    state.events.push({
      type: 'thorns',
      src: defender,
      dst: attacker,
      dmg: reflect,
      eff: reflectEffective,
    })
  }

  strikeDeaths(state, attacker, defender)
  if (!state.winner) state.turn = defender
}

export function runCombat(
  player: Combatant,
  enemy: Combatant,
  options: CombatOptions = {},
): CombatState {
  const state = createCombat(player, enemy, options)
  while (!state.winner) tick(state)
  return state
}

/** Advances the seeded RNG stored in CombatState. Reserved for crit/evade. */
export function nextRandom(state: CombatState): number {
  const step = mulberry32Step(state.rngSeed)
  state.rngSeed = step.state
  return step.value
}
