import { balance } from '../engine/balance.ts'
import type { ArtifactId } from '../engine/artifacts.ts'
import type { CombatEvent, Side } from '../engine/combat.ts'
import { COMBAT_CLASSES, type CombatClass, type Faction } from '../engine/types.ts'
import { className, factionName, t } from '../i18n.ts'

/** Playback speed of the combat view; the allowed values come from balance.json. */
export type Speed = number

export type SideNames = Record<Side, string>

export const FACTION_COLORS: Record<Faction, number> = {
  light: 0xf2c14e,
  darkness: 0x7b6cf6,
  horde: 0x8fbf4d,
  demon: 0xd9534f,
}

/**
 * The label tables stay exported for existing tests and callers, but the
 * getters resolve through the active locale so a language switch is not frozen
 * at module-import time. New code should prefer `factionName`/`className`.
 */
export const FACTION_LABELS = {
  get light() { return factionName('light') },
  get darkness() { return factionName('darkness') },
  get horde() { return factionName('horde') },
  get demon() { return factionName('demon') },
} satisfies Record<Faction, string>

export const CLASS_LABELS = {
  get warrior() { return className('warrior') },
  get archer() { return className('archer') },
  get mage() { return className('mage') },
  get rider() { return className('rider') },
  get boss() { return className('boss') },
} satisfies Record<CombatClass, string>

export const CLASS_GLYPHS: Record<CombatClass, string> = {
  warrior: '⚔',
  archer: '➶',
  mage: '✦',
  rider: '➤',
  boss: '♛',
}

export const ARTIFACT_LABELS = {
  get vitality() { return t('artifact.vitality') },
  get sharpening() { return t('artifact.sharpening') },
  get regeneration() { return t('artifact.regeneration') },
  get thorns() { return t('artifact.thorns') },
} satisfies Record<ArtifactId, string>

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

/** Human-readable localized log line for one engine event. */
export function formatEvent(event: CombatEvent, names: SideNames): string {
  switch (event.type) {
    case 'combatStart':
      return t('combat.event.start')
    case 'initiative': {
      if (event.tieBreak === 'coinFlip') {
        const roll = event.roll ?? 0
        return t('combat.event.initiativeCoin', {
          speed: event.playerSpeed,
          roll: roll.toFixed(2),
          name: names[event.first],
        })
      }
      const firstSpeed =
        event.first === 'player' ? event.playerSpeed : event.enemySpeed
      const secondSpeed =
        event.first === 'player' ? event.enemySpeed : event.playerSpeed
      const relation = firstSpeed === secondSpeed ? '=' : '>'
      return t('combat.event.initiative', {
        name: names[event.first],
        first: firstSpeed,
        relation,
        second: secondSpeed,
      })
    }
    case 'suppress':
      return t('combat.event.suppress', {
        side: names[event.side],
        faction: factionName(event.faction),
      })
    case 'steal':
      return t('combat.event.steal', {
        to: names[event.to],
        hp: event.hp,
        atk: event.atk,
        from: names[event.from],
      })
    case 'hit': {
      if (event.evade) {
        return t('combat.event.evade', {
          src: names[event.src],
          dst: names[event.dst],
        })
      }
      return t(event.crit ? 'combat.event.hitCrit' : 'combat.event.hit', {
        src: names[event.src],
        dst: names[event.dst],
        dmg: event.dmg,
        eff: event.eff,
      })
    }
    case 'thorns':
      return t('combat.event.thorns', {
        src: names[event.src],
        eff: event.eff,
        dst: names[event.dst],
      })
    case 'revive':
      return t('combat.event.revive', {
        side: names[event.side],
        hp: event.hp,
      })
    case 'death':
      return t('combat.event.death', { side: names[event.side] })
    case 'combatEnd':
      return t('combat.event.end', { name: names[event.winner] })
  }
}
