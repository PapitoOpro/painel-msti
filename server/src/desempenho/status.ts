export type Situation = 'atingida' | 'quase' | 'atencao' | 'abaixo';

/** Below this many cases in the month a percentage says little: the screen shows "poucos casos ainda". */
export const MIN_CASES = 5;

/** Bands of the support goals guide (result relative to the target), without the money. */
export function situation(result: number, target: number, kind: 'min' | 'max'): Situation {
  const ratio = kind === 'min' ? result / target : result <= target ? 1 : target / result;
  if (ratio >= 1) return 'atingida';
  if (ratio >= 0.9) return 'quase';
  if (ratio >= 0.7) return 'atencao';
  return 'abaixo';
}
