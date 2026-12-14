import type { RunOutcome } from '../engine/progression.ts'
import { t } from '../i18n.ts'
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
      title: t('results.failedTitle'),
      subtitle: t('results.failedSubtitle'),
      actions: [
        { label: t('results.menu'), scene: SCENES.menu, primary: true },
        { label: t('results.collection'), scene: SCENES.collection, primary: false },
        {
          label: t('results.reset'),
          scene: SCENES.menu,
          primary: false,
          reset: true,
        },
      ],
    }
  }

  if (outcome === 'cleared') {
    return {
      title: t('results.bossTitle'),
      subtitle: t('results.clearedSubtitle'),
      actions: [
        { label: t('results.collection'), scene: SCENES.collection, primary: true },
        { label: t('results.squad'), scene: SCENES.squad, primary: false },
      ],
    }
  }

  return {
    title: t('results.evacuationTitle'),
    subtitle: t('results.evacuationSubtitle'),
    actions: [
      { label: t('results.collection'), scene: SCENES.collection, primary: true },
      { label: t('results.squad'), scene: SCENES.squad, primary: false },
    ],
  }
}
