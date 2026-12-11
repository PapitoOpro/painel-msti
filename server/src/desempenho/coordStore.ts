import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { logger } from '../logger.js';
import type { MetricId } from './service.js';
import type { Situation } from './status.js';

export type DeliveryId = 'relatorio' | 'treinamentos' | 'implantacao' | 'backlog';
export const DELIVERY_STATUSES = ['cumprida', 'nao_cumprida', 'pendente'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const DELIVERY_IDS: DeliveryId[] = ['relatorio', 'treinamentos', 'implantacao', 'backlog'];

export interface Delivery {
  status: DeliveryStatus;
  obs: string;
  by: string | null;
  at: string | null;
}
export interface MetaSnapshot {
  value: number | null;
  situation: Situation | null;
  fewCases: boolean;
}
/** Person → metric id → snapshot. */
export type TeamMetas = Record<string, Partial<Record<MetricId, MetaSnapshot>>>;

export interface CoordMonth {
  /** `metas` is missing in months recorded before the per-goal detail existed. */
  equipe: { media: number | null; pessoas: Record<string, number | null>; at: string; metas?: TeamMetas } | null;
  backlog: { count: number; at: string } | null;
  entregas: Record<DeliveryId, Delivery>;
  /** Last time the month's closing went to finance (by = sender's e-mail). */
  envio: { by: string; at: string } | null;
}

type StoredMonth = Omit<CoordMonth, 'entregas'> & { entregas: Partial<Record<DeliveryId, Delivery>> };
interface State {
  meses: Record<string, StoredMonth>;
}

const deliverySchema = z.object({
  status: z.enum(DELIVERY_STATUSES),
  obs: z.string(),
  by: z.string().nullable(),
  at: z.string().nullable(),
});
const metaSchema = z.object({
  value: z.number().nullable(),
  situation: z.enum(['atingida', 'quase', 'atencao', 'abaixo']).nullable(),
  fewCases: z.boolean(),
});
const monthSchema = z.object({
  equipe: z
    .object({
      media: z.number().nullable(),
      pessoas: z.record(z.string(), z.number().nullable()),
      at: z.string(),
      metas: z.record(z.string(), z.record(z.string(), metaSchema)).optional(),
    })
    .nullable()
    .default(null),
  backlog: z.object({ count: z.number(), at: z.string() }).nullable().default(null),
  entregas: z.record(z.string(), deliverySchema).default({}),
  envio: z.object({ by: z.string(), at: z.string() }).nullable().default(null),
});
const stateSchema = z.object({ meses: z.record(z.string(), monthSchema) });

const emptyMonth = (): StoredMonth => ({ equipe: null, backlog: null, entregas: {}, envio: null });
const sameMap = (a: Record<string, number | null>, b: Record<string, number | null>): boolean => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => k in b && a[k] === b[k]);
};

/**
 * Coordination archive per month: last team average / backlog count seen, and the partners' delivery marks.
 * Delivery notes (`obs`) are free text and must never be logged.
 */
export class CoordStore {
  private state: State;

  constructor(private readonly file: string) {
    this.state = this.load();
  }

  recordTeam(month: string, media: number | null, pessoas: Record<string, number | null>, at: Date, metas?: TeamMetas): void {
    const m = this.ensure(month);
    const prev = m.equipe;
    const changed = !prev || prev.media !== media || !sameMap(prev.pessoas, pessoas) || JSON.stringify(prev.metas) !== JSON.stringify(metas);
    m.equipe = { media, pessoas: { ...pessoas }, at: at.toISOString(), ...(metas ? { metas: structuredClone(metas) } : {}) };
    if (changed) this.save();
  }

  recordBacklog(month: string, count: number, at: Date): void {
    const m = this.ensure(month);
    const changed = !m.backlog || m.backlog.count !== count;
    m.backlog = { count, at: at.toISOString() };
    if (changed) this.save();
  }

  mark(month: string, id: DeliveryId, status: DeliveryStatus, obs: string, by: string, at: Date): void {
    const entregas = this.ensure(month).entregas;
    const previous = entregas[id];
    entregas[id] = { status, obs, by, at: at.toISOString() };
    try {
      this.save();
    } catch (err) {
      // Memory must not keep a mark that was never persisted.
      if (previous) entregas[id] = previous;
      else delete entregas[id];
      throw err;
    }
  }

  recordSent(month: string, by: string, at: Date): void {
    const m = this.ensure(month);
    const previous = m.envio;
    m.envio = { by, at: at.toISOString() };
    try {
      this.save();
    } catch (err) {
      m.envio = previous;
      throw err;
    }
  }

  /** A fresh copy of the month: missing deliveries come back as pending. */
  month(month: string): CoordMonth {
    const m = this.state.meses[month] ?? emptyMonth();
    const entregas = {} as Record<DeliveryId, Delivery>;
    for (const id of DELIVERY_IDS) entregas[id] = { status: 'pendente', obs: '', by: null, at: null, ...m.entregas[id] };
    return {
      equipe: m.equipe && { ...m.equipe, pessoas: { ...m.equipe.pessoas }, ...(m.equipe.metas ? { metas: structuredClone(m.equipe.metas) } : {}) },
      backlog: m.backlog && { ...m.backlog },
      entregas,
      envio: m.envio && { ...m.envio },
    };
  }

  private ensure(month: string): StoredMonth {
    return (this.state.meses[month] ??= emptyMonth());
  }

  private load(): State {
    if (!existsSync(this.file)) return { meses: {} };
    try {
      return stateSchema.parse(JSON.parse(readFileSync(this.file, 'utf8'))) as State;
    } catch (err) {
      // never include file content: it may hold delivery notes
      logger.warn({ error: err instanceof Error ? err.name : 'error' }, 'desempenho: unreadable coordination file, starting empty');
      // Keep the bad file: the next save would otherwise overwrite the partners' marks for good.
      try {
        renameSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      } catch (renameErr) {
        logger.warn({ error: renameErr instanceof Error ? renameErr.name : 'error' }, 'desempenho: cannot set the unreadable coordination file aside');
      }
      return { meses: {} };
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.file);
  }
}
