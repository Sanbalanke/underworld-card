import type { CombatEvent } from '../engine/combat.ts'
import { formatEvent, type SideNames } from './presentation.ts'

export interface FeedUpdate {
  /** Formatted lines produced by events that arrived since the previous drain. */
  added: string[]
  /** The visible tail of the log, newest last. */
  lines: string[]
}

const DEFAULT_LIMIT = 8

/**
 * A cursor over `CombatState.events`. The engine appends to the array, so the
 * view only has to poll and render new entries — it never derives combat
 * numbers on its own.
 */
export class EventFeed {
  private cursor = 0
  private readonly history: string[] = []
  private readonly names: SideNames
  private readonly limit: number

  constructor(names: SideNames, limit = DEFAULT_LIMIT) {
    this.names = names
    this.limit = limit
  }

  drain(events: readonly CombatEvent[]): FeedUpdate {
    const added: string[] = []

    while (this.cursor < events.length) {
      const event = events[this.cursor]
      this.cursor += 1
      if (!event) continue
      const line = formatEvent(event, this.names)
      this.history.push(line)
      added.push(line)
    }

    const overflow = this.history.length - this.limit
    if (overflow > 0) this.history.splice(0, overflow)

    return { added, lines: [...this.history] }
  }

  get lines(): readonly string[] {
    return this.history
  }
}
