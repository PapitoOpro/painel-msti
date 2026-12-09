import type { DesempenhoView, MetricId, MetricView } from './service.js';
import type { Situation } from './status.js';

export type PillarId = 'chamados' | 'satisfacao' | 'atendimento' | 'qualidade';

export interface PillarView {
  id: PillarId;
  weight: number;
  paid: number;
  fewCases: boolean;
  pending: boolean;
  locked: boolean;
}

export interface VariableEstimate {
  percent: number;
  pillars: PillarView[];
}

const PAY: Record<Situation, number> = { atingida: 100, quase: 75, atencao: 50, abaixo: 0 };
const round1 = (n: number): number => Math.round(n * 10) / 10;

const PILLARS: { id: PillarId; weight: number; metrics: MetricId[] }[] = [
  { id: 'chamados', weight: 35, metrics: ['prazo', 'reabertura'] },
  { id: 'satisfacao', weight: 30, metrics: ['satisfacao', 'respondidas'] },
  { id: 'atendimento', weight: 25, metrics: ['primeiraResposta'] },
  { id: 'qualidade', weight: 10, metrics: [] },
];

/** Estimated variable (in %) for one technician; null when a source is unavailable. Not the official calculation. */
export function estimateVariable(view: DesempenhoView): VariableEstimate | null {
  if (view.metrics.some((m) => !m.available)) return null;
  const byId = new Map<MetricId, MetricView>(view.metrics.map((m) => [m.id, m]));
  const pillars = PILLARS.map((def): PillarView => {
    const base = { id: def.id, weight: def.weight, pending: def.id === 'qualidade', locked: false };
    if (def.id === 'atendimento' && view.lockWarning) return { ...base, paid: 0, fewCases: false, locked: true };
    const usable = def.metrics
      .map((id) => byId.get(id))
      .filter((m): m is MetricView & { situation: Situation } => m !== undefined && !m.fewCases && m.situation !== null);
    if (usable.length === 0) return { ...base, paid: 100, fewCases: def.metrics.length > 0 };
    return { ...base, paid: Math.min(...usable.map((m) => PAY[m.situation])), fewCases: false };
  });
  return { percent: round1(pillars.reduce((n, p) => n + (p.weight * p.paid) / 100, 0)), pillars };
}

/** Simple average of the estimates that exist; null when none. */
export function teamAverage(estimates: (VariableEstimate | null)[]): number | null {
  const valid = estimates.filter((e): e is VariableEstimate => e !== null);
  if (valid.length === 0) return null;
  return round1(valid.reduce((n, e) => n + e.percent, 0) / valid.length);
}
