import type { CombatEvent } from '../engine/combat.ts'

/** Short procedural cues used by the view. No external audio assets exist. */
export type SoundCue =
  | 'hover'
  | 'press'
  | 'deploy'
  | 'hit'
  | 'crit'
  | 'chest'
  | 'trapHit'
  | 'trapDodge'
  | 'levelUp'
  | 'artifact'
  | 'victory'
  | 'defeat'

interface CueTone {
  freq: number
  duration: number
  volume: number
  type: OscillatorType
  /** Offset inside the cue, in seconds. */
  delay?: number
  /** Optional pitch glide target, used for impacts. */
  slideTo?: number
}

/** Master stays below unity; a compressor keeps stacked cues from clipping. */
const MASTER_VOLUME = 0.28
const HOVER_THROTTLE_MS = 60
const IMPACT_THROTTLE_MS = 45
const STORAGE_KEY = 'underworld-card.muted'

/**
 * Hover is the quietest layer, press is slightly louder and gameplay events
 * are the brightest. Values are relative to the master gain.
 */
const CUES: Record<SoundCue, readonly CueTone[]> = {
  hover: [{ freq: 880, duration: 0.055, volume: 0.05, type: 'sine' }],
  press: [
    { freq: 620, duration: 0.07, volume: 0.09, type: 'triangle' },
    { freq: 940, duration: 0.055, volume: 0.045, type: 'sine', delay: 0.018 },
  ],
  deploy: [
    { freq: 330, duration: 0.07, volume: 0.08, type: 'triangle' },
    { freq: 494, duration: 0.09, volume: 0.075, type: 'sine', delay: 0.055 },
  ],
  hit: [{ freq: 190, duration: 0.06, volume: 0.095, type: 'triangle', slideTo: 140 }],
  crit: [
    { freq: 320, duration: 0.07, volume: 0.11, type: 'square', slideTo: 210 },
    { freq: 680, duration: 0.09, volume: 0.07, type: 'sine', delay: 0.03 },
  ],
  chest: [
    { freq: 523, duration: 0.08, volume: 0.08, type: 'sine', delay: 0 },
    { freq: 659, duration: 0.08, volume: 0.08, type: 'sine', delay: 0.06 },
    { freq: 784, duration: 0.12, volume: 0.09, type: 'sine', delay: 0.12 },
  ],
  trapHit: [
    { freq: 170, duration: 0.13, volume: 0.11, type: 'sawtooth', slideTo: 110 },
    { freq: 120, duration: 0.16, volume: 0.08, type: 'triangle', delay: 0.08 },
  ],
  trapDodge: [
    { freq: 660, duration: 0.06, volume: 0.06, type: 'sine' },
    { freq: 990, duration: 0.09, volume: 0.055, type: 'sine', delay: 0.05 },
  ],
  levelUp: [
    { freq: 523, duration: 0.09, volume: 0.08, type: 'triangle', delay: 0 },
    { freq: 659, duration: 0.09, volume: 0.08, type: 'triangle', delay: 0.08 },
    { freq: 784, duration: 0.09, volume: 0.085, type: 'triangle', delay: 0.16 },
    { freq: 1046, duration: 0.15, volume: 0.09, type: 'sine', delay: 0.24 },
  ],
  artifact: [
    { freq: 392, duration: 0.11, volume: 0.08, type: 'sine', delay: 0 },
    { freq: 523, duration: 0.11, volume: 0.085, type: 'sine', delay: 0.1 },
    { freq: 659, duration: 0.11, volume: 0.09, type: 'sine', delay: 0.2 },
    { freq: 784, duration: 0.2, volume: 0.095, type: 'triangle', delay: 0.3 },
  ],
  victory: [
    { freq: 523, duration: 0.12, volume: 0.085, type: 'triangle', delay: 0 },
    { freq: 659, duration: 0.12, volume: 0.09, type: 'triangle', delay: 0.11 },
    { freq: 784, duration: 0.12, volume: 0.095, type: 'triangle', delay: 0.22 },
    { freq: 1046, duration: 0.26, volume: 0.1, type: 'sine', delay: 0.33 },
  ],
  defeat: [
    { freq: 392, duration: 0.16, volume: 0.09, type: 'triangle', delay: 0 },
    { freq: 330, duration: 0.16, volume: 0.085, type: 'triangle', delay: 0.14 },
    { freq: 262, duration: 0.18, volume: 0.08, type: 'triangle', delay: 0.28 },
    { freq: 196, duration: 0.28, volume: 0.085, type: 'sine', delay: 0.42 },
  ],
}

function readStoredMuted(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function storeMuted(muted: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, muted ? '1' : '0')
  } catch {
    // Private mode or disabled storage: the in-memory state still works.
  }
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

/**
 * Tiny WebAudio manager. It creates the context lazily on the first gesture,
 * plays procedural oscillator blips and keeps one persisted mute flag for the
 * whole app.
 */
class AudioManager {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private muted = readStoredMuted()
  private lastHoverAt = -Infinity
  private lastImpactAt = -Infinity
  private readonly listeners = new Set<(muted: boolean) => void>()

  isMuted(): boolean {
    return this.muted
  }

  subscribe(listener: (muted: boolean) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return
    this.muted = muted
    storeMuted(muted)

    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(
        muted ? 0 : MASTER_VOLUME,
        this.ctx.currentTime,
        0.01,
      )
    }

    for (const listener of this.listeners) listener(muted)
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted)
    return this.muted
  }

  /** Called by the global gesture listener and by every cue attempt. */
  resume(): void {
    const ctx = this.ensureContext()
    if (ctx && ctx.state === 'suspended') void ctx.resume()
  }

  play(cue: SoundCue, delayMs = 0): void {
    if (this.muted) return

    const now = nowMs()
    if (cue === 'hover') {
      if (now - this.lastHoverAt < HOVER_THROTTLE_MS) return
      this.lastHoverAt = now
    }
    if (cue === 'hit' || cue === 'crit') {
      if (now - this.lastImpactAt < IMPACT_THROTTLE_MS) return
      this.lastImpactAt = now
    }

    const ctx = this.ensureContext()
    if (!ctx || !this.master) return

    for (const tone of CUES[cue]) {
      this.schedule(ctx, tone, delayMs / 1000)
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return this.ctx
    }

    const Ctor =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!Ctor) return null

    this.ctx = new Ctor()
    this.master = this.ctx.createGain()
    this.master.gain.value = this.muted ? 0 : MASTER_VOLUME

    const compressor = this.ctx.createDynamicsCompressor()
    compressor.threshold.value = -16
    compressor.knee.value = 10
    compressor.ratio.value = 4
    compressor.attack.value = 0.003
    compressor.release.value = 0.15

    this.master.connect(compressor)
    compressor.connect(this.ctx.destination)
    return this.ctx
  }

  private schedule(ctx: AudioContext, tone: CueTone, delay: number): void {
    const start = ctx.currentTime + delay + (tone.delay ?? 0)
    const end = start + tone.duration
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = tone.type
    osc.frequency.setValueAtTime(tone.freq, start)
    if (tone.slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(tone.slideTo, end)
    }

    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.linearRampToValueAtTime(tone.volume, start + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)

    osc.connect(gain)
    gain.connect(this.master!)
    osc.start(start)
    osc.stop(end + 0.02)
  }
}

export const audio = new AudioManager()

/** Resume the context on the first real gesture, as required by browsers. */
function installUnlock(): void {
  if (typeof window === 'undefined') return
  const unlock = (): void => audio.resume()
  window.addEventListener('pointerdown', unlock, { capture: true, once: true })
  window.addEventListener('keydown', unlock, { capture: true, once: true })
}

installUnlock()

/** View-side mapping for combat events: hits and crits only. */
export function playCombatEventSound(event: CombatEvent): void {
  if (event.type === 'hit') {
    if (event.evade) return
    audio.play(event.crit ? 'crit' : 'hit')
    return
  }

  if (event.type === 'thorns') audio.play('hit')
}
