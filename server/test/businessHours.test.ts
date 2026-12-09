import { describe, expect, it } from 'vitest';
import { addBusinessMinutes, businessMinutesBetween, isBusinessTime } from '../src/businessHours.js';

// America/Sao_Paulo = UTC-3. 2026-11-20 is a Friday; 11-22 Sunday; 11-23 Monday.
const sp = (iso: string): Date => new Date(`${iso}-03:00`);

describe('businessHours', () => {
  it('sunday_has_zero_business_minutes', () => {
    expect(businessMinutesBetween(sp('2026-11-22T10:00:00'), sp('2026-11-22T16:00:00'), [])).toBe(0);
  });

  it('friday_17_55_to_monday_09_05_is_10_minutes', () => {
    expect(businessMinutesBetween(sp('2026-11-20T17:55:00'), sp('2026-11-23T09:05:00'), [])).toBe(10);
  });

  it('holiday_is_skipped', () => {
    expect(businessMinutesBetween(sp('2026-11-20T17:55:00'), sp('2026-11-23T09:05:00'), ['2026-11-23'])).toBe(5);
  });

  it('boundaries_09_00_inclusive_18_00_exclusive', () => {
    expect(isBusinessTime(sp('2026-11-20T09:00:00'), [])).toBe(true);
    expect(isBusinessTime(sp('2026-11-20T08:59:59'), [])).toBe(false);
    expect(isBusinessTime(sp('2026-11-20T17:59:59'), [])).toBe(true);
    expect(isBusinessTime(sp('2026-11-20T18:00:00'), [])).toBe(false);
  });

  it('uses_sao_paulo_time_not_utc', () => {
    // 11:00Z is 08:00 in Sao Paulo (closed); 12:00Z is 09:00 (open).
    expect(isBusinessTime(new Date('2026-11-20T11:00:00Z'), [])).toBe(false);
    expect(isBusinessTime(new Date('2026-11-20T12:00:00Z'), [])).toBe(true);
  });

  it('returns_zero_when_to_is_before_from', () => {
    expect(businessMinutesBetween(sp('2026-11-20T11:00:00'), sp('2026-11-20T10:00:00'), [])).toBe(0);
  });

  it('add_business_minutes_skips_night_and_weekend', () => {
    // Friday 17:30 + 60 business minutes = Monday 09:30.
    expect(addBusinessMinutes(sp('2026-12-11T17:30:00'), 60, []).toISOString()).toBe(sp('2026-12-14T09:30:00').toISOString());
  });

  it('add_business_minutes_from_before_opening', () => {
    expect(addBusinessMinutes(sp('2026-12-10T07:00:00'), 540, []).toISOString()).toBe(sp('2026-12-10T18:00:00').toISOString());
  });

  it('add_business_minutes_skips_holidays', () => {
    expect(addBusinessMinutes(sp('2026-12-24T17:00:00'), 120, ['2026-12-25']).toISOString()).toBe(sp('2026-12-28T10:00:00').toISOString());
  });

  it('add_business_minutes_with_an_invalid_date_returns_at_once', () => {
    expect(Number.isNaN(addBusinessMinutes(new Date('not a date'), 60, []).getTime())).toBe(true);
    expect(Number.isNaN(addBusinessMinutes(sp('2026-12-10T10:00:00'), Number.NaN, []).getTime())).toBe(true);
  });
});
