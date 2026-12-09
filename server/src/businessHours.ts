const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo is UTC-3 year-round (no DST since 2019)
const DAY_MS = 86_400_000;
export const OPEN_MIN = 9 * 60;
export const CLOSE_MIN = 18 * 60;

/** Local (Sao Paulo) wall clock expressed as a UTC-based Date. */
const local = (d: Date): Date => new Date(d.getTime() - SP_OFFSET_MS);
const dateKey = (l: Date): string => l.toISOString().slice(0, 10);

function isBusinessDay(l: Date, holidays: string[]): boolean {
  const dow = l.getUTCDay();
  return dow >= 1 && dow <= 5 && !holidays.includes(dateKey(l));
}

export function isBusinessTime(d: Date, holidays: string[]): boolean {
  const l = local(d);
  const min = l.getUTCHours() * 60 + l.getUTCMinutes();
  return isBusinessDay(l, holidays) && min >= OPEN_MIN && min < CLOSE_MIN;
}

/** Business minutes (may be fractional) between two instants. */
export function businessMinutesBetween(from: Date, to: Date, holidays: string[]): number {
  const start = local(from).getTime();
  const end = local(to).getTime();
  if (end <= start) return 0;
  let totalMs = 0;
  for (let dayStart = start - (((start % DAY_MS) + DAY_MS) % DAY_MS); dayStart < end; dayStart += DAY_MS) {
    if (!isBusinessDay(new Date(dayStart), holidays)) continue;
    const open = dayStart + OPEN_MIN * 60_000;
    const close = dayStart + CLOSE_MIN * 60_000;
    totalMs += Math.max(0, Math.min(end, close) - Math.max(start, open));
  }
  return totalMs / 60_000;
}

/** Instant reached after `minutes` business minutes counted from `from` (deadline of a business-hours SLA). */
export function addBusinessMinutes(from: Date, minutes: number, holidays: string[]): Date {
  // An invalid date or amount would never reach the deadline: answer "invalid" instead of looping forever.
  if (Number.isNaN(from.getTime()) || !Number.isFinite(minutes)) return new Date(Number.NaN);
  const start = local(from).getTime();
  let left = minutes * 60_000;
  for (let dayStart = start - (((start % DAY_MS) + DAY_MS) % DAY_MS); ; dayStart += DAY_MS) {
    if (!isBusinessDay(new Date(dayStart), holidays)) continue;
    const open = Math.max(start, dayStart + OPEN_MIN * 60_000);
    const close = dayStart + CLOSE_MIN * 60_000;
    const available = Math.max(0, close - open);
    if (left <= available) return new Date(open + left + SP_OFFSET_MS);
    left -= available;
  }
}
