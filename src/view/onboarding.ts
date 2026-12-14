import type { MetaState } from '../engine/meta.ts'
import { t } from '../i18n.ts'

/** Kept for compatibility with the onboarding test; UI reads the keys below. */
export const ONBOARDING_TIPS = [
  'Собери отряд: 2 воина, 2 лучника, 2 мага, 2 всадника и босс-знамя',
  'В данже побеждённый враг не лечит тебя: береги HP или эвакуируйся после 9-го',
  'Камни улучшают карты, а 2 карты 2 уровня снимают цепи с босса фракции',
] as const

export function onboardingTips(): string[] {
  return [t('menu.tip1'), t('menu.tip2'), t('menu.tip3')]
}

export function needsOnboarding(state: MetaState): boolean {
  return state.onboardingSeen !== true
}

/** Marks the hints as shown; call through MetaStore so the flag is saved. */
export function completeOnboarding(state: MetaState): void {
  state.onboardingSeen = true
}
