import { describe, expect, it } from 'vitest';
import { formatMinutes, shortDateTime } from './format';

describe('formatMinutes', () => {
  it('keeps_minutes_under_an_hour_and_uses_hours_above', () => {
    expect(formatMinutes(48)).toBe('48 min');
    expect(formatMinutes(700)).toBe('11h 40');
    expect(formatMinutes(1300)).toBe('21h 40');
  });
});

describe('shortDateTime', () => {
  it('drops_year_and_seconds_in_sao_paulo_time', () => {
    expect(shortDateTime('2026-12-11T07:58:34.000Z')).toBe('11/12 04:58');
  });
});
