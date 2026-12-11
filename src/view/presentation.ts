import { balance } from '../engine/balance.ts'
import type { ArtifactId } from '../engine/artifacts.ts'
import type { CombatEvent, Side } from '../engine/combat.ts'
import { COMBAT_CLASSES, type CombatClass, type Faction } from '../engine/types.ts'

/** Playback speed of the combat view; the allowed values come from balance.json. */
export type Speed = number

export type SideNames = Record<Side, string>

export const FACTION_COLORS: Record<Faction, number> = {
  light: 0xf2c14e,
  darkness: 0x7b6cf6,
  horde: 0x8fbf4d,
  demon: 0xd9534f,
}

export const FACTION_LABELS: Record<Faction, string> = {
  light: 'Свет',
  darkness: 'Тьма',
  horde: 'Орда',
  demon: 'Демоны',
}

export const CLASS_LABELS: Record<CombatClass, string> = {
  warrior: 'Воин',
  archer: 'Лучник',
  mage: 'Маг',
  rider: 'Всадник',
  boss: 'Босс',
}

export const CLASS_GLYPHS: Record<CombatClass, string> = {
  warrior: '⚔',
  archer: '➶',
  mage: '✦',
  rider: '➤',
  boss: '♛',
}

export const ARTIFACT_LABELS: Record<ArtifactId, string> = {
  vitality: 'Живучесть',
  sharpening: 'Заточка',
  regeneration: 'Регенерация',
  thorns: 'Шипы',
}

export const ARTIFACT_GLYPHS: Record<ArtifactId, string> = {
  vitality: '❤',
  sharpening: '⚔',
  regeneration: '✚',
  thorns: '✸',
}

export interface MatrixHints {
  /** Classes this card hits for more than 1x damage. */
  strong: CombatClass[]
  /** Classes that hit this card for more than 1x damage. */
  weak: CombatClass[]
}

/**
 * Reads the class matrix from balance.json at runtime. Keeping the lookup here
 * prevents the view from duplicating the multiplier table.
 */
export function matrixHints(cls: CombatClass): MatrixHints {
  return {
    strong: COMBAT_CLASSES.filter((defender) => balance.matrix[cls][defender] > 1),
    weak: COMBAT_CLASSES.filter((attacker) => balance.matrix[attacker][cls] > 1),
  }
}

/** Returns a 0..1 bar ratio; guards against zero and negative max hp. */
export function hpRatio(hp: number, maxHp: number): number {
  if (maxHp <= 0) return 0
  return Math.min(Math.max(hp / maxHp, 0), 1)
}

/** Converts a Phaser color integer into a CSS hex string for text styles. */
export function colorToCss(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`
}

/** Delay between engine ticks for the selected playback speed. */
export function tickDelay(baseMs: number, speed: Speed): number {
  return baseMs / speed
}

export function defaultSpeed(): Speed {
  return balance.combat.speedOptions[0] ?? 1
}

/** Cycles through `combat.speedOptions`, falling back to the first option. */
export function otherSpeed(speed: Speed): Speed {
  const options = balance.combat.speedOptions
  if (options.length === 0) return speed

  const index = options.indexOf(speed)
  if (index < 0) return options[0] ?? speed
  return options[(index + 1) % options.length] ?? speed
}

/** Human-readable log line for one engine event. */
export function formatEvent(event: CombatEvent, names: SideNames): string {
  switch (event.type) {
    case 'combatStart':
      return 'Бой начался'
    case 'initiative': {
      if (event.tieBreak === 'coinFlip') {
        const roll = event.roll ?? 0
        return `Инициатива: равная скорость ${event.playerSpeed} → coin flip (${roll.toFixed(2)}), первый удар: ${names[event.first]}`
      }
      const firstSpeed =
        event.first === 'player' ? event.playerSpeed : event.enemySpeed
      const secondSpeed =
        event.first === 'player' ? event.enemySpeed : event.playerSpeed
      const relation = firstSpeed === secondSpeed ? '=' : '>'
      return `Первый удар: ${names[event.first]} (скорость ${firstSpeed} ${relation} ${secondSpeed})`
    }
    case 'suppress':
      return `${names[event.side]}: трейт «${FACTION_LABELS[event.faction]}» подавлен`
    case 'steal':
      return `${names[event.to]} крадёт ${event.hp} HP и ${event.atk} атаки у стороны «${names[event.from]}»`
    case 'hit': {
      if (event.evade) return `${names[event.src]} промахивается по ${names[event.dst]}`
      const crit = event.crit ? ' · крит' : ''
      return `${names[event.src]} → ${names[event.dst]}: ${event.dmg} урона (${event.eff})${crit}`
    }
    case 'thorns':
      return `${names[event.src]} отражает ${event.eff} урона в ${names[event.dst]}`
    case 'revive':
      return `${names[event.side]} воскресает с ${event.hp} HP`
    case 'death':
      return `${names[event.side]} погибает`
    case 'combatEnd':
      return `Победа: ${names[event.winner]}`
  }
}
