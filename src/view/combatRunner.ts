import { tick as advanceCombat, type CombatState } from '../engine/combat.ts'
import { defaultSpeed, tickDelay, type Speed } from './presentation.ts'

export interface CombatRunnerOptions {
  /** Base delay between strikes at 1x. */
  tickMs: number
  speed?: Speed
  /** Called after every engine tick. */
  onTick?: (state: CombatState) => void
  /** Called once when the combat reaches a winner. */
  onFinish?: (state: CombatState) => void
}

/**
 * Timer-driven playback of a `CombatState`. Both the «Бой» tab and the dungeon
 * duel share this runner, so strike pacing, tick order and 1x/2x behaviour are
 * identical in both places. It contains no combat rules of its own.
 */
export class CombatRunner {
  readonly state: CombatState
  private readonly baseMs: number
  private readonly onTick?: (state: CombatState) => void
  private readonly onFinish?: (state: CombatState) => void
  private speed: Speed
  private timer: ReturnType<typeof setTimeout> | null = null
  private finishNotified = false

  constructor(state: CombatState, options: CombatRunnerOptions) {
    this.state = state
    this.baseMs = options.tickMs
    this.speed = options.speed ?? defaultSpeed()
    this.onTick = options.onTick
    this.onFinish = options.onFinish
  }

  get currentSpeed(): Speed {
    return this.speed
  }

  get running(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer) return

    if (this.state.winner) {
      this.notifyFinish()
      return
    }

    this.schedule()
  }

  stop(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
  }

  setSpeed(speed: Speed): void {
    if (this.speed === speed) return
    this.speed = speed

    if (this.timer) {
      this.stop()
      this.schedule()
    }
  }

  /** Advances the engine by exactly one strike without touching the timer. */
  tick(): void {
    if (this.state.winner) return

    advanceCombat(this.state)
    this.onTick?.(this.state)

    if (this.state.winner) this.notifyFinish()
  }

  private schedule(): void {
    if (this.state.winner) return

    this.timer = setTimeout(() => {
      this.timer = null
      this.tick()
      if (!this.state.winner) this.schedule()
    }, tickDelay(this.baseMs, this.speed))
  }

  private notifyFinish(): void {
    if (this.finishNotified) return
    this.finishNotified = true
    this.onFinish?.(this.state)
  }
}
