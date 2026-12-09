import { describe, expect, it } from 'vitest';
import { situation } from '../src/desempenho/status.js';

describe('situation', () => {
  it('min_targets_use_result_over_target', () => {
    expect(situation(85, 85, 'min')).toBe('atingida');
    expect(situation(77, 85, 'min')).toBe('quase');
    expect(situation(60, 85, 'min')).toBe('atencao');
    expect(situation(59, 85, 'min')).toBe('abaixo');
  });

  it('max_targets_use_target_over_result_above_target', () => {
    expect(situation(0, 10, 'max')).toBe('atingida');
    expect(situation(10, 10, 'max')).toBe('atingida');
    expect(situation(11, 10, 'max')).toBe('quase');
    expect(situation(12, 10, 'max')).toBe('atencao');
    expect(situation(20, 10, 'max')).toBe('abaixo');
  });
});
