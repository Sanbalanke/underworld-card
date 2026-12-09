import { describe, expect, it } from 'vitest'
import { runResultView } from './dungeonResults.ts'
import { SCENES } from './routing.ts'

describe('dungeon result view', () => {
  it('gives a failed run its own title, exits and a fresh start', () => {
    const view = runResultView('failed')

    expect(view.title).toBe('Забег провален')
    expect(view.actions.map((action) => action.label)).toEqual([
      'В меню',
      'В коллекцию',
      'Сброс прогресса',
    ])
    expect(view.actions.map((action) => action.scene)).toEqual([
      SCENES.menu,
      SCENES.collection,
      SCENES.menu,
    ])
  })

  it('keeps the collection or squad exits after a successful run', () => {
    for (const outcome of ['cleared', 'evacuated'] as const) {
      const view = runResultView(outcome)
      expect(view.actions.map((action) => action.scene)).toEqual([
        SCENES.collection,
        SCENES.squad,
      ])
    }
  })
})
