/**
 * Percent conversion helper. 100 is a structural constant (percent base),
 * not game balance, so this module is exempt from the magic-number guard.
 */
export const PERCENT_BASE = 100

export function percentOf(value: number, percent: number): number {
  return (value * percent) / PERCENT_BASE
}

export function percentRatio(part: number, whole: number): number {
  return (part / whole) * PERCENT_BASE
}
