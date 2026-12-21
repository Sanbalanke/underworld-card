import type { MetaState } from '../engine/meta.ts'
import { t } from '../i18n.ts'

/** Kept for compatibility with the onboarding test; UI reads the keys below. */
export const ONBOARDING_TIPS = [
  'Забег — собери отряд и веди его по карте-графу: бои на кубах, ловушки, сундуки, босс или эвакуация с добычей.',
  'Турнир — арена выдаёт арендных бойцов: правь строй заменами и забирай банк, только выиграв все три раунда.',
  'Отряд — девять слотов (2/2/2/2/1): собирай состав и знамя босса, включающее трейты фракции; вход в данж от одной карты.',
  'Коллекция — все твои карты: опыт за удары и камни поднимают уровни 1→2→3 со сменой арта; две карты 2-го уровня снимают цепи с босса фракции.',
  'Магазин — покупай карты за золото и перекатывай ассортимент за камень: офферы берутся только из карт, которых у тебя нет.',
  'Настройки пока в разработке; сброс прогресса начинает новую кампанию.',
] as const

export function onboardingIntro(): string {
  return t('menu.onboardingIntro')
}

export function onboardingTips(): string[] {
  return [
    t('menu.tip1'),
    t('menu.tip2'),
    t('menu.tip3'),
    t('menu.tip4'),
    t('menu.tip5'),
    t('menu.tip6'),
  ]
}

export function onboardingFinal(): string {
  return t('menu.onboardingFinal')
}

export function needsOnboarding(state: MetaState): boolean {
  return state.onboardingSeen !== true
}

/** Marks the hints as shown; call through MetaStore so the flag is saved. */
export function completeOnboarding(state: MetaState): void {
  state.onboardingSeen = true
}
