/**
 * mulberry32 PRNG. The numeric constants below are algorithm parameters,
 * not game balance, so this module is exempt from the engine magic-number guard.
 */
export interface RngStep {
  state: number
  value: number
}

export function mulberry32Step(state: number): RngStep {
  const nextState = (state + 0x6d2b79f5) | 0
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return {
    state: nextState,
    value: ((t ^ (t >>> 14)) >>> 0) / 4294967296,
  }
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    const step = mulberry32Step(state)
    state = step.state
    return step.value
  }
}

/** Fair coin threshold for seeded binary decisions (for example initiative). */
export const COIN_FLIP_THRESHOLD = 0.5
