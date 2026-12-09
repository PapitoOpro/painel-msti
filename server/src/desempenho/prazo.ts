import { addBusinessMinutes, businessMinutesBetween } from '../businessHours.js';
import { logger } from '../logger.js';
import type { PrazoTicket } from './prazoCsv.js';

export interface PrazoRules {
  holidays: string[];
  /** TipoOcorrencia values that are projects, not support (compared by "contains", accent and case insensitive). */
  projectTypes: string[];
}

export interface ToFinish {
  id: number;
  priority: string;
  /** Business minutes past the deadline; 0 when still on time. */
  overdueMin: number;
  dueToday: boolean;
}

export interface PrazoResult {
  /** Counted tickets resolved within the deadline. */
  ok: number;
  /** Counted tickets: concluded ones plus open ones already past the deadline. */
  total: number;
  /** The person's concluded tickets (any type): denominator of the reopen rate. */
  concluded: number;
  toFinish: ToFinish[];
}

const NORMAL_MIN = 540; // 1 business day
const URGENT_MIN = 1620; // 3 business days
const SP_OFFSET_MS = 3 * 3_600_000;

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const spDay = (d: Date): string => new Date(d.getTime() - SP_OFFSET_MS).toISOString().slice(0, 10);

/** Calendar month (YYYY-MM) in São Paulo. */
export const spMonth = (d: Date): string => spDay(d).slice(0, 7);

export function limitMinutes(priority: string): number {
  const p = fold(priority);
  return p === 'critica' || p === 'alta' ? URGENT_MIN : NORMAL_MIN;
}

const isKnownPriority = (priority: string): boolean => ['normal', 'critica', 'alta'].includes(fold(priority));

export function isProject(type: string, projectTypes: string[]): boolean {
  const t = fold(type);
  return projectTypes.some((p) => fold(p) && t.includes(fold(p)));
}

/**
 * Deadline result of one person in the month. Time runs in business minutes from the opening to the last
 * interaction recorded (the report has no "moved to Feito" time). Open tickets past the deadline count as late;
 * open ones still on time are left out. Carry-over tickets (opened in earlier months) only feed `toFinish`.
 */
export function evaluatePrazo(month: PrazoTicket[], carryOver: PrazoTicket[], agent: string, now: Date, rules: PrazoRules): PrazoResult {
  const mine = (t: PrazoTicket): boolean => t.agent === agent && !t.deleted;
  const counted = (t: PrazoTicket): boolean => mine(t) && !isProject(t.type, rules.projectTypes);
  const result: PrazoResult = { ok: 0, total: 0, concluded: 0, toFinish: [] };

  const unknown = new Set(month.filter(counted).map((t) => t.priority).filter((p) => !isKnownPriority(p)));
  if (unknown.size > 0) logger.warn({ priorities: [...unknown] }, 'desempenho: unknown priority, using the Normal deadline');

  const pending = (t: PrazoTicket): ToFinish | null => {
    const deadline = addBusinessMinutes(new Date(t.openedAt), limitMinutes(t.priority), rules.holidays);
    if (Number.isNaN(deadline.getTime())) return null;
    if (now > deadline) return { id: t.id, priority: t.priority, overdueMin: Math.round(businessMinutesBetween(deadline, now, rules.holidays)), dueToday: false };
    return spDay(deadline) === spDay(now) ? { id: t.id, priority: t.priority, overdueMin: 0, dueToday: true } : null;
  };

  for (const t of month) {
    if (!mine(t)) continue;
    if (t.concludedAt) result.concluded += 1;
    if (!counted(t)) continue;
    if (t.concludedAt) {
      result.total += 1;
      const spent = businessMinutesBetween(new Date(t.openedAt), new Date(t.lastInteractionAt), rules.holidays);
      if (spent <= limitMinutes(t.priority)) result.ok += 1;
      continue;
    }
    const p = pending(t);
    if (p && !p.dueToday) result.total += 1;
    if (p) result.toFinish.push(p);
  }
  for (const t of carryOver) {
    if (!counted(t) || t.concludedAt) continue;
    const p = pending(t);
    if (p) result.toFinish.push(p);
  }
  result.toFinish.sort((a, b) => b.overdueMin - a.overdueMin || Number(b.dueToday) - Number(a.dueToday));
  return result;
}
