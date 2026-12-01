import { describe, expect, it } from 'vitest'
import type { CombatEvent } from '../engine/combat.ts'
import { EventFeed } from './eventFeed.ts'
import type { SideNames } from './presentation.ts'

const names: SideNames = { player: 'Игрок', enemy: 'Враг' }

function startEvents(): CombatEvent[] {
  return [{ type: 'combatStart' }]
}

describe('EventFeed', () => {
  it('returns only events that arrived since the previous drain', () => {
    const events = startEvents()
    const feed = new EventFeed(names)

    expect(feed.drain(events).added).toEqual(['Бой начался'])
    expect(feed.drain(events).added).toEqual([])
    expect(feed.drain(events).lines).toEqual(['Бой начался'])
  })

  it('appends new events in order', () => {
    const events = startEvents()
    const feed = new EventFeed(names)
    feed.drain(events)

    events.push({ type: 'death', side: 'enemy' })
    events.push({
      type: 'combatEnd',
      winner: 'player',
      stats: {
        player: { dealt: 1, effective: 1, taken: 0 },
        enemy: { dealt: 0, effective: 0, taken: 1 },
      },
    })

    const update = feed.drain(events)
    expect(update.added).toEqual(['Враг погибает', 'Победа: Игрок'])
    expect(update.lines).toEqual(['Бой начался', 'Враг погибает', 'Победа: Игрок'])
  })

  it('keeps only the most recent lines up to the limit', () => {
    const events = startEvents()
    const feed = new EventFeed(names, 2)
    feed.drain(events)

    events.push({ type: 'death', side: 'enemy' })
    events.push({ type: 'death', side: 'player' })

    const update = feed.drain(events)
    expect(update.added).toHaveLength(2)
    expect(update.lines).toEqual(['Враг погибает', 'Игрок погибает'])
    expect(feed.lines).toEqual(['Враг погибает', 'Игрок погибает'])
  })

  it('is a no-op for an empty event stream', () => {
    const feed = new EventFeed(names)
    expect(feed.drain([])).toEqual({ added: [], lines: [] })
  })
})
