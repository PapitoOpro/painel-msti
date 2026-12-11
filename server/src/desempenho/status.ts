export const SITUATIONS = ['atingida', 'quase', 'atencao', 'abaixo'] as const;
export type Situation = (typeof SITUATIONS)[number];

/** Below this many cases in the month a percentage says little: the screen shows "poucos casos ainda". */
export const MIN_CASES = 5;

/** Bands of the support goals guide (result relative to the target), without the money. */
export function ratio(result: number, target: number, kind: 'min' | 'max'): number {
  if (kind === 'min') return result / target;
  return result <= target ? 1 : target / result;
}

export function situation(result: number, target: number, kind: 'min' | 'max'): Situation {
  const r = ratio(result, target, kind);
  if (r >= 1) return 'atingida';
  if (r >= 0.9) return 'quase';
  if (r >= 0.7) return 'atencao';
  return 'abaixo';
}
