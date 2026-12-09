import type { RunOutcome } from '../engine/progression.ts'
import { SCENES, type SceneKey } from './routing.ts'

export interface RunResultAction {
  label: string
  scene: SceneKey
  primary: boolean
  /** Wipes the save and starts a fresh starter game before leaving. */
  reset?: boolean
}

export interface RunResultView {
  title: string
  subtitle: string
  actions: RunResultAction[]
}

/** Title, subtitle and exit buttons for the end-of-run overlay. */
export function runResultView(outcome: RunOutcome): RunResultView {
  if (outcome === 'failed') {
    return {
      title: 'Забег провален',
      subtitle: 'Отряд потерян',
      actions: [
        { label: 'В меню', scene: SCENES.menu, primary: true },
        { label: 'В коллекцию', scene: SCENES.collection, primary: false },
        {
          label: 'Сброс прогресса',
          scene: SCENES.menu,
          primary: false,
          reset: true,
        },
      ],
    }
  }

  if (outcome === 'cleared') {
    return {
      title: 'Босс повержен',
      subtitle: 'Подземелье пройдено',
      actions: [
        { label: 'В коллекцию', scene: SCENES.collection, primary: true },
        { label: 'Отряд', scene: SCENES.squad, primary: false },
      ],
    }
  }

  return {
    title: 'Эвакуация',
    subtitle: 'Отряд выбрался после 9-го раунда',
    actions: [
      { label: 'В коллекцию', scene: SCENES.collection, primary: true },
      { label: 'Отряд', scene: SCENES.squad, primary: false },
    ],
  }
}
