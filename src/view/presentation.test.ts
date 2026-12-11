import { describe, expect, it } from 'vitest'
import type { CombatEvent } from '../engine/combat.ts'
import { COMBAT_CLASSES, FACTIONS } from '../engine/types.ts'
import { balance } from '../engine/balance.ts'
import {
  CLASS_GLYPHS,
  CLASS_LABELS,
  FACTION_COLORS,
  FACTION_LABELS,
  colorToCss,
  defaultSpeed,
  formatEvent,
  hpRatio,
  otherSpeed,
  tickDelay,
  type SideNames,
} from './presentation.ts'

const names: SideNames = { player: 'Игрок', enemy: 'Враг' }

describe('hpRatio', () => {
  it('maps hp to a 0..1 ratio', () => {
    expect(hpRatio(50, 100)).toBe(0.5)
    expect(hpRatio(100, 100)).toBe(1)
    expect(hpRatio(0, 100)).toBe(0)
  })

  it('clamps out-of-range values', () => {
    expect(hpRatio(-10, 100)).toBe(0)
    expect(hpRatio(150, 100)).toBe(1)
  })

  it('guards against a zero or negative max hp', () => {
    expect(hpRatio(10, 0)).toBe(0)
    expect(hpRatio(10, -5)).toBe(0)
  })
})

describe('colorToCss', () => {
  it('pads the hex representation to six digits', () => {
    expect(colorToCss(0xff0000)).toBe('#ff0000')
    expect(colorToCss(0x00ff00)).toBe('#00ff00')
    expect(colorToCss(0x0000ff)).toBe('#0000ff')
  })
})

describe('playback speed', () => {
  it('halves the tick delay at 2x', () => {
    expect(tickDelay(800, 1)).toBe(800)
    expect(tickDelay(800, 2)).toBe(400)
  })

  it('toggles between 1x and 2x', () => {
    expect(otherSpeed(1)).toBe(2)
    expect(otherSpeed(2)).toBe(1)
  })

  it('reads the default and the option cycle from balance.json', () => {
    const [first, second] = balance.combat.speedOptions

    expect(defaultSpeed()).toBe(first)
    expect(otherSpeed(first!)).toBe(second)
    expect(otherSpeed(second!)).toBe(first)
  })
})

describe('palette', () => {
  it('covers every faction', () => {
    for (const faction of FACTIONS) {
      expect(FACTION_COLORS[faction], faction).toBeTypeOf('number')
      expect(FACTION_LABELS[faction], faction).toBeTruthy()
    }
  })

  it('covers every class', () => {
    for (const cls of COMBAT_CLASSES) {
      expect(CLASS_GLYPHS[cls], cls).toBeTruthy()
      expect(CLASS_LABELS[cls], cls).toBeTruthy()
    }
  })
})

describe('formatEvent', () => {
  const cases: Array<[string, CombatEvent, string]> = [
    ['combatStart', { type: 'combatStart' }, 'Бой начался'],
    [
      'initiative player',
      { type: 'initiative', first: 'player', playerSpeed: 6, enemySpeed: 3 },
      'Первый удар: Игрок (скорость 6 > 3)',
    ],
    [
      'initiative enemy',
      { type: 'initiative', first: 'enemy', playerSpeed: 3, enemySpeed: 8 },
      'Первый удар: Враг (скорость 8 > 3)',
    ],
    [
      'initiative coin flip',
      {
        type: 'initiative',
        first: 'player',
        playerSpeed: 4,
        enemySpeed: 4,
        tieBreak: 'coinFlip',
        roll: 0.601,
      },
      'Инициатива: равная скорость 4 → coin flip (0.60), первый удар: Игрок',
    ],
    [
      'suppress',
      { type: 'suppress', side: 'player', faction: 'light' },
      'Игрок: трейт «Свет» подавлен',
    ],
    [
      'steal',
      { type: 'steal', to: 'player', from: 'enemy', hp: 10, atk: 1 },
      'Игрок крадёт 10 HP и 1 атаки у стороны «Враг»',
    ],
    [
      'hit',
      {
        type: 'hit',
        src: 'player',
        dst: 'enemy',
        dmg: 12,
        eff: 8,
        evade: false,
        crit: false,
      },
      'Игрок → Враг: 12 урона (8)',
    ],
    [
      'hit with crit',
      {
        type: 'hit',
        src: 'enemy',
        dst: 'player',
        dmg: 20,
        eff: 20,
        evade: false,
        crit: true,
      },
      'Враг → Игрок: 20 урона (20) · крит',
    ],
    [
      'evade',
      {
        type: 'hit',
        src: 'player',
        dst: 'enemy',
        dmg: 0,
        eff: 0,
        evade: true,
        crit: false,
      },
      'Игрок промахивается по Враг',
    ],
    [
      'thorns',
      { type: 'thorns', src: 'enemy', dst: 'player', dmg: 2, eff: 2 },
      'Враг отражает 2 урона в Игрок',
    ],
    [
      'revive',
      { type: 'revive', side: 'enemy', hp: 15 },
      'Враг воскресает с 15 HP',
    ],
    ['death', { type: 'death', side: 'player' }, 'Игрок погибает'],
    [
      'combatEnd',
      {
        type: 'combatEnd',
        winner: 'player',
        stats: {
          player: { dealt: 0, effective: 0, taken: 0 },
          enemy: { dealt: 0, effective: 0, taken: 0 },
        },
      },
      'Победа: Игрок',
    ],
  ]

  it.each(cases)('formats %s', (_label, event, expected) => {
    expect(formatEvent(event, names)).toBe(expected)
  })
})
