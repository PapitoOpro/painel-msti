import { businessMinutesBetween, isBusinessTime } from './businessHours.js';

export type SlaState = 'waiting_customer' | 'outside_hours' | 'ok' | 'near' | 'overdue';

export const NEAR_RATIO = 0.8;

/**
 * @param waitingSince unix seconds of the customer message still awaiting a human reply (null = nobody waiting)
 */
export function classifyConversation(
  waitingSince: number | null,
  now: Date,
  cfg: { limitMin: number; holidays: string[] },
): SlaState {
  if (waitingSince === null) return 'waiting_customer';
  const minutes = businessMinutesBetween(new Date(waitingSince * 1000), now, cfg.holidays);
  if (minutes === 0 && !isBusinessTime(now, cfg.holidays)) return 'outside_hours';
  if (minutes > cfg.limitMin) return 'overdue';
  if (minutes >= cfg.limitMin * NEAR_RATIO) return 'near';
  return 'ok';
}
