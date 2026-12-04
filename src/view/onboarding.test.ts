import { describe, expect, it } from 'vitest'
import {
  SAVE_KEY,
  createNewGame,
  loadGame,
  saveGame,
  type MetaState,
  type StorageLike,
} from '../engine/meta.ts'
import {
  ONBOARDING_TIPS,
  completeOnboarding,
  needsOnboarding,
} from './onboarding.ts'

function fakeStorage(
  initial: Record<string, string> = {},
): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))

  return {
    data,
    getItem(key: string): string | null {
      return data.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      data.set(key, value)
    },
    removeItem(key: string): void {
      data.delete(key)
    },
  }
}

describe('first-run onboarding', () => {
  it('shows three hints on a fresh save and only until dismissed', () => {
    const state = createNewGame()

    expect(ONBOARDING_TIPS).toHaveLength(3)
    expect(ONBOARDING_TIPS.every((tip) => tip.length > 0)).toBe(true)
    expect(needsOnboarding(state)).toBe(true)

    completeOnboarding(state)

    expect(state.onboardingSeen).toBe(true)
    expect(needsOnboarding(state)).toBe(false)
  })

  it('persists the seen flag so hints never return after reload', () => {
    const storage = fakeStorage()
    const state = createNewGame()
    completeOnboarding(state)
    saveGame(state, storage)

    const loaded = loadGame(storage)

    expect(loaded.warning).toBeNull()
    expect(loaded.state.onboardingSeen).toBe(true)
    expect(needsOnboarding(loaded.state)).toBe(false)

    const raw = JSON.parse(storage.data.get(SAVE_KEY)!) as MetaState
    expect(raw.onboardingSeen).toBe(true)
  })

  it('treats a pre-T-14 save without the flag as not shown yet', () => {
    const state = createNewGame()
    delete state.onboardingSeen
    const storage = fakeStorage({ [SAVE_KEY]: JSON.stringify(state) })

    const loaded = loadGame(storage)

    expect(loaded.warning).toBeNull()
    expect(needsOnboarding(loaded.state)).toBe(true)
  })
})
