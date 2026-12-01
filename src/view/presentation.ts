import type { CombatEvent, Side } from '../engine/combat.ts'
import type { CombatClass, Faction } from '../engine/types.ts'

/** Playback speed of the combat view. */
export type Speed = 1 | 2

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

export function otherSpeed(speed: Speed): Speed {
  return speed === 1 ? 2 : 1
}

/** Human-readable log line for one engine event. */
export function formatEvent(event: CombatEvent, names: SideNames): string {
  switch (event.type) {
    case 'combatStart':
      return 'Бой начался'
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
