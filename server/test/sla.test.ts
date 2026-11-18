import { describe, expect, it } from 'vitest';
import { classifyConversation } from '../src/sla.js';

const sp = (iso: string): Date => new Date(`${iso}-03:00`);
const unix = (d: Date): number => Math.floor(d.getTime() / 1000);
const cfg = { limitMin: 10, holidays: [] as string[] };

describe('classifyConversation', () => {
  it('message_in_hours_over_10_is_overdue', () => {
    const now = sp('2026-11-20T10:15:00');
    expect(classifyConversation(unix(sp('2026-11-20T10:00:00')), now, cfg)).toBe('overdue');
  });

  it('at_8_minutes_is_near_and_at_7_is_ok', () => {
    expect(classifyConversation(unix(sp('2026-11-20T10:00:00')), sp('2026-11-20T10:08:00'), cfg)).toBe('near');
    expect(classifyConversation(unix(sp('2026-11-20T10:00:00')), sp('2026-11-20T10:07:00'), cfg)).toBe('ok');
  });

  it('received_out_of_hours_is_outside_hours_until_09_00_then_counts', () => {
    const received = unix(sp('2026-11-22T20:00:00')); // Sunday night
    expect(classifyConversation(received, sp('2026-11-23T08:00:00'), cfg)).toBe('outside_hours');
    expect(classifyConversation(received, sp('2026-11-23T09:05:00'), cfg)).toBe('ok');
    expect(classifyConversation(received, sp('2026-11-23T09:12:00'), cfg)).toBe('overdue');
  });

  it('null_waiting_since_is_waiting_customer', () => {
    expect(classifyConversation(null, sp('2026-11-20T10:00:00'), cfg)).toBe('waiting_customer');
  });

  it('holiday_morning_stays_outside_hours', () => {
    const received = unix(sp('2026-11-22T20:00:00'));
    expect(classifyConversation(received, sp('2026-11-23T10:00:00'), { ...cfg, holidays: ['2026-11-23'] })).toBe('outside_hours');
  });
});
