import { balance } from '../engine/balance.ts'
import type { Side } from '../engine/combat.ts'
import type { DiceCombatState, DiceEvent } from '../engine/diceCombat.ts'
import type { Faction } from '../engine/types.ts'
import { t, traitName } from '../i18n.ts'
import { audio } from './audio.ts'
import type { DiceDuelView } from './DiceDuelView.ts'
import { L } from './layout.ts'

/** TR-01 trait names used by ability floats and enemy info panels. */
export const TRAIT_TYPES: Record<Faction, string> = {
  light: 'suppress',
  darkness: 'revive',
  horde: 'berserk',
  demon: 'steal',
}

export interface DiceRoundAnimationOptions {
  state: DiceCombatState
  screen: DiceDuelView
  events: readonly DiceEvent[]
  /** HP shown before the round resolves; floats decrement from these values. */
  before: { player: number; enemy: number }
  /** Read on every step so a 1x/2x toggle affects the rest of the round. */
  speed: () => number
  isAlive: () => boolean
  schedule: (delay: number, fn: () => void) => void
  /** Called after the last event and result delay while the state is resolved/finished. */
  onDone: () => void
}

/**
 * Shared diceCombat round animation used by dungeon duels and tournament
 * relays: reveal banner, strike events in initiative order, riposte/Break
 * floats and the final HP refresh. It owns no combat rules.
 */
export function animateDiceRound(options: DiceRoundAnimationOptions): void {
  const { state, screen, events, before, speed, isAlive, schedule, onDone } = options
  const shown: Record<Side, number> = {
    player: before.player,
    enemy: before.enemy,
  }
  const threshold = balance.dice.breakThreshold
  let cursor = 0

  const finish = (): void => {
    if (!isAlive()) return
    onDone()
  }

  const stepDelay = (): number =>
    Math.max(120, Math.round(balance.dice.resolveStepMs / speed()))

  const next = (): void => {
    if (!isAlive()) return
    const event = events[cursor]
    if (!event) {
      finish()
      return
    }
    cursor += 1
    applyDiceEvent(screen, state, event, shown, threshold)
    if (cursor >= events.length) {
      const delay = Math.max(200, Math.round(balance.dice.resultDelayMs / speed()))
      schedule(delay, finish)
    } else {
      schedule(stepDelay(), next)
    }
  }

  next()
}

export function applyDiceEvent(
  screen: DiceDuelView,
  state: DiceCombatState,
  event: DiceEvent,
  shown: Record<Side, number>,
  threshold: number,
): void {
  const refresh = (active: Side | null): void => {
    screen.refresh({ hp: { ...shown }, active })
  }
  const subtract = (side: Side, amount: number): void => {
    shown[side] = Math.max(0, shown[side] - amount)
  }

  switch (event.type) {
    case 'reveal':
      audio.play('deploy')
      screen.spawnBanner(t('dice.banner.reveal'), L.color.gold)
      refresh(state.initiative.first)
      break
    case 'counter':
      audio.play('press')
      if (event.blocked) {
        screen.spawnFloater(event.side, t('dice.float.block'), L.color.success)
      }
      refresh(event.side)
      break
    case 'attack':
      refresh(event.side)
      break
    case 'hit':
    case 'riposte': {
      subtract(event.dst, event.eff)
      audio.play('hit')
      const partial = event.type === 'hit' && event.partial === true
      screen.spawnFloater(
        event.dst,
        event.type === 'riposte'
          ? t('dice.float.riposte', { amount: event.eff })
          : partial
            ? t('dice.float.partial', { amount: event.eff })
            : t('dice.float.hit', { amount: event.eff }),
        event.type === 'riposte'
          ? L.color.gold
          : partial
            ? L.color.warning
            : L.color.danger,
      )
      refresh(event.src)
      break
    }
    case 'thorns':
      subtract(event.dst, event.eff)
      audio.play('hit')
      screen.spawnFloater(
        event.dst,
        t('dice.float.thorns', { amount: event.eff }),
        L.color.warning,
      )
      refresh(event.src)
      break
    case 'recovery':
      audio.play('deploy')
      screen.spawnFloater(
        event.side,
        t('dice.float.recovery', { gain: event.gain }),
        L.color.xp,
      )
      break
    case 'enemyBlocked':
      audio.play('press')
      screen.spawnFloater(
        'enemy',
        t('dice.float.enemyBlocked', {
          name: t(`dice.action.${event.action}`),
        }),
        L.color.warning,
      )
      break
    case 'ability':
      if (event.active) {
        audio.play('artifact')
        screen.spawnFloater(
          'player',
          t('dice.float.ability', {
            name: traitName(TRAIT_TYPES[event.faction]),
          }),
          L.color.gold,
        )
      } else {
        audio.play('press')
        screen.spawnFloater(
          'player',
          t('dice.float.abilityOff'),
          L.color.mute,
        )
      }
      break
    case 'break':
      audio.play('press')
      screen.spawnFloater(
        'player',
        t('dice.float.break', { value: event.value, max: threshold }),
        L.color.gold,
      )
      break
    case 'stun':
      audio.play('crit')
      screen.spawnFloater('enemy', t('dice.float.stun'), L.color.warning)
      screen.spawnBanner(t('dice.float.stun'), L.color.warning)
      refresh(event.side === 'enemy' ? 'enemy' : 'player')
      break
    case 'revive':
      shown[event.side] = event.hp
      audio.play('artifact')
      screen.spawnFloater(
        event.side,
        t('dice.float.revive', { hp: event.hp }),
        L.color.success,
      )
      refresh(event.side)
      break
    case 'death':
      audio.play('hit')
      break
    default:
      break
  }
}
