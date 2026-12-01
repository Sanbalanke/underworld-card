import { reflectDamage, type ArtifactLoadout } from './artifacts.ts'
import { balance } from './balance.ts'
import { multiplier } from './matrix.ts'
import { percentOf, percentRatio } from './percent.ts'
import { mulberry32Step } from './rng.ts'
import type { CombatClass, Faction } from './types.ts'

export type Side = 'player' | 'enemy'

export interface Combatant {
  cardId: string
  faction: Faction
  cls: CombatClass
  atk: number
  maxHp: number
  hp: number
}

export interface CombatStats {
  dealt: number
  effective: number
  taken: number
}

export type CombatEvent =
  | { type: 'combatStart' }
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

function damageOf(state: CombatState, side: Side): number {
  const attacker = state[side]
  const defender = state[opposite(side)]
  return Math.floor(effectiveAtk(state, side) * multiplier(attacker.cls, defender.cls))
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
  const state: CombatState = {
    seed,
    rngSeed: seed,
    tick: 0,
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
  applyLight(state)
  applyDemonSteal(state)
  resolveDeaths(state)

  return state
}

export function tick(state: CombatState): void {
  if (state.winner) return

  state.tick += 1

  const playerDamage = damageOf(state, 'player')
  const enemyDamage = damageOf(state, 'enemy')
  const playerEffective = Math.min(playerDamage, Math.max(state.enemy.hp, 0))
  const enemyEffective = Math.min(enemyDamage, Math.max(state.player.hp, 0))

  state.enemy.hp -= playerEffective
  state.player.hp -= enemyEffective

  state.stats.player.dealt += playerDamage
  state.stats.player.effective += playerEffective
  state.stats.player.taken += enemyEffective
  state.stats.enemy.dealt += enemyDamage
  state.stats.enemy.effective += enemyEffective
  state.stats.enemy.taken += playerEffective

  state.events.push({
    type: 'hit',
    src: 'player',
    dst: 'enemy',
    dmg: playerDamage,
    eff: playerEffective,
    evade: false,
    crit: false,
  })
  state.events.push({
    type: 'hit',
    src: 'enemy',
    dst: 'player',
    dmg: enemyDamage,
    eff: enemyEffective,
    evade: false,
    crit: false,
  })

  const playerReflect = reflectDamage(playerEffective, state.artifacts.enemy)
  const enemyReflect = reflectDamage(enemyEffective, state.artifacts.player)
  const playerReflectEff = Math.min(playerReflect, Math.max(state.player.hp, 0))
  const enemyReflectEff = Math.min(enemyReflect, Math.max(state.enemy.hp, 0))

  state.player.hp -= playerReflectEff
  state.enemy.hp -= enemyReflectEff

  if (playerReflect > 0) {
    state.stats.enemy.dealt += playerReflect
    state.stats.enemy.effective += playerReflectEff
    state.stats.player.taken += playerReflectEff
    state.events.push({
      type: 'thorns',
      src: 'enemy',
      dst: 'player',
      dmg: playerReflect,
      eff: playerReflectEff,
    })
  }

  if (enemyReflect > 0) {
    state.stats.player.dealt += enemyReflect
    state.stats.player.effective += enemyReflectEff
    state.stats.enemy.taken += enemyReflectEff
    state.events.push({
      type: 'thorns',
      src: 'player',
      dst: 'enemy',
      dmg: enemyReflect,
      eff: enemyReflectEff,
    })
  }

  resolveDeaths(state)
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
