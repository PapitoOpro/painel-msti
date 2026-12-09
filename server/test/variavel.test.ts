import { describe, expect, it } from 'vitest';
import type { DesempenhoView, MetricId, MetricView } from '../src/desempenho/service.js';
import type { Situation } from '../src/desempenho/status.js';
import { estimateVariable, teamAverage } from '../src/desempenho/variavel.js';

const IDS: MetricId[] = ['prazo', 'reabertura', 'primeiraResposta', 'satisfacao', 'respondidas'];

function metric(id: MetricId, over: Partial<MetricView> = {}): MetricView {
  return { id, value: 90, target: 85, kind: 'min', cases: 20, fewCases: false, situation: 'atingida', available: true, updatedAt: null, ...over };
}

function view(over: Partial<Record<MetricId, Partial<MetricView>>> = {}, lockWarning = false): DesempenhoView {
  return {
    person: 'Ana',
    month: '2026-12',
    metrics: IDS.map((id) => metric(id, over[id])),
    satisfacaoMedia: 4.5,
    lockWarning,
    focus: [],
    toFinish: [],
  };
}

const sit = (situation: Situation): Partial<MetricView> => ({ situation });
const pillar = (v: DesempenhoView, id: string) => estimateVariable(v)!.pillars.find((p) => p.id === id)!;

describe('estimateVariable', () => {
  it('all_met_is_100', () => {
    expect(estimateVariable(view())!.percent).toBe(100);
  });

  it('pillar_pays_the_worse_of_its_two_metrics', () => {
    const v = view({ prazo: sit('atingida'), reabertura: sit('atencao') });
    expect(pillar(v, 'chamados').paid).toBe(50);
    expect(estimateVariable(v)!.percent).toBe(82.5);
  });

  it('few_cases_metric_is_ignored_inside_pillar', () => {
    const v = view({ satisfacao: { fewCases: true, situation: null, value: null }, respondidas: sit('abaixo') });
    expect(pillar(v, 'satisfacao').paid).toBe(0);
  });

  it('pillar_without_enough_cases_counts_full', () => {
    const few = { fewCases: true, situation: null, value: null };
    const p = pillar(view({ prazo: few, reabertura: few }), 'chamados');
    expect(p.paid).toBe(100);
    expect(p.fewCases).toBe(true);
  });

  it('quality_lock_zeroes_atendimento', () => {
    const v = view({ primeiraResposta: sit('atingida') }, true);
    const p = pillar(v, 'atendimento');
    expect(p.paid).toBe(0);
    expect(p.locked).toBe(true);
    expect(estimateVariable(v)!.percent).toBe(75);
  });

  it('unavailable_source_gives_null', () => {
    expect(estimateVariable(view({ respondidas: { available: false, situation: null, value: null } }))).toBeNull();
  });

  it('quality_counts_full_and_pending', () => {
    const p = pillar(view(), 'qualidade');
    expect(p.paid).toBe(100);
    expect(p.pending).toBe(true);
  });
});

describe('teamAverage', () => {
  it('team_average_skips_null', () => {
    const e = (percent: number) => ({ percent, pillars: [] });
    expect(teamAverage([e(90), null, e(70)])).toBe(80);
    expect(teamAverage([null])).toBeNull();
  });
});
