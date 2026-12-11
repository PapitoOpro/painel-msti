import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Mailbox } from '../src/collectors/bomcontroleMailboxes.js';
import type { MailReport } from '../src/collectors/bomcontroleReport.js';
import type { WebTicket } from '../src/collectors/bomcontroleWeb.js';
import { logger } from '../src/logger.js';
import { CoordStore } from '../src/desempenho/coordStore.js';
import type { PrazoResult } from '../src/desempenho/prazo.js';
import { PrazoStore } from '../src/desempenho/prazoStore.js';
import { ReopenTracker } from '../src/desempenho/reopens.js';
import { buildView, createDesempenhoService, type DesempenhoDeps, type FechamentoMessage } from '../src/desempenho/service.js';
import { estimateVariable, teamAverage } from '../src/desempenho/variavel.js';
import type { WootdeskPersonStats } from '../src/desempenho/wootdeskStats.js';

const victor: Mailbox = { email: 'victor@mstiautomacao.com.br', pass: '', name: 'Victor', role: 'tecnico', suporte: true, gestor: false };
const gabriela: Mailbox = { email: 'gabriela@mstiautomacao.com.br', pass: '', name: 'Gabriela Rocha', role: 'tecnico', suporte: true, gestor: false, wootdeskName: 'Gabriela' };
const rafael: Mailbox = { email: 'rafael@mstiautomacao.com.br', pass: '', name: 'Rafael', role: 'tecnico', suporte: false, gestor: true };
const carla: Mailbox = { email: 'carla@mstiautomacao.com.br', pass: '', name: 'Carla', role: 'apoio', suporte: false, gestor: true, coordenador: true, socio: false };
const marcos: Mailbox = { email: 'marcos@mstiautomacao.com.br', pass: '', name: 'Marcos', role: 'apoio', suporte: false, gestor: false, coordenador: false, socio: true };
const NOW = new Date('2026-12-09T15:00:00-03:00');

const prazo = (over: Partial<PrazoResult> = {}): PrazoResult => ({ ok: 18, total: 20, concluded: 19, toFinish: [], ...over });
const woot = (over: Partial<WootdeskPersonStats> = {}): WootdeskPersonStats => ({
  firstResponse: { ok: 17, total: 20 },
  csat: { good: 9, total: 10, avg: 4.6, sent: 100 },
  ...over,
});
const inputs = (over: Record<string, unknown> = {}) => ({
  prazo: prazo(),
  reopens: 1,
  woot: woot(),
  prazoAt: '2026-12-09T10:00:00.000Z',
  wootAt: '2026-12-09T17:55:00.000Z',
  month: '2026-12',
  ...over,
});
const metric = (v: ReturnType<typeof buildView>, id: string) => v.metrics.find((m) => m.id === id)!;

describe('buildView', () => {
  it('percent_values_and_situations_per_metric', () => {
    const v = buildView(victor, inputs());
    expect(metric(v, 'prazo')).toMatchObject({ value: 90, target: 85, kind: 'min', cases: 20, situation: 'atingida', available: true });
    expect(metric(v, 'primeiraResposta')).toMatchObject({ value: 85, target: 90, situation: 'quase', updatedAt: '2026-12-09T17:55:00.000Z' });
    expect(metric(v, 'satisfacao')).toMatchObject({ value: 90, target: 85, situation: 'atingida' });
    expect(metric(v, 'respondidas')).toMatchObject({ value: 10, target: 20, cases: 100, situation: 'abaixo' });
    expect(v).toMatchObject({ person: 'Victor', month: '2026-12', satisfacaoMedia: 4.6 });
  });

  it('reopen_rate_denominator_is_concluded_plus_reopened', () => {
    const m = metric(buildView(victor, inputs()), 'reabertura');
    expect(m).toMatchObject({ value: 5, target: 10, kind: 'max', cases: 20, situation: 'atingida', updatedAt: '2026-12-09T10:00:00.000Z' });
  });

  it('less_than_5_cases_sets_fewCases_and_null_situation', () => {
    const m = metric(buildView(victor, inputs({ prazo: prazo({ ok: 2, total: 4 }) })), 'prazo');
    expect(m).toMatchObject({ fewCases: true, value: null, situation: null, cases: 4 });
  });

  it('lock_warning_when_avg_below_4', () => {
    expect(buildView(victor, inputs({ woot: woot({ csat: { good: 5, total: 10, avg: 3.9, sent: 50 } }) })).lockWarning).toBe(true);
    expect(buildView(victor, inputs()).lockWarning).toBe(false);
  });

  it('lock_warning_needs_at_least_5_ratings', () => {
    expect(buildView(victor, inputs({ woot: woot({ csat: { good: 0, total: 4, avg: 3, sent: 50 } }) })).lockWarning).toBe(false);
    expect(buildView(victor, inputs({ woot: woot({ csat: { good: 2, total: 5, avg: 3.8, sent: 50 } }) })).lockWarning).toBe(true);
  });

  it('focus_lists_atencao_and_abaixo_worst_first', () => {
    const v = buildView(victor, inputs({ woot: woot({ firstResponse: { ok: 14, total: 20 } }) }));
    // primeiraResposta 70% of 90 (0.78, atenção); respondidas 10% of 20 (0.5, abaixo).
    expect(v.focus).toEqual(['respondidas', 'primeiraResposta']);
  });

  it('missing_source_marks_metric_unavailable', () => {
    const v = buildView(victor, inputs({ woot: null, wootAt: null }));
    expect(metric(v, 'primeiraResposta')).toMatchObject({ available: false, value: null, situation: null });
    expect(metric(v, 'prazo').available).toBe(true);
    expect(v.focus).toEqual([]);
  });
});

const csvOf = (rows: string[]): string =>
  ['﻿CodigoTicket;TituloTicket;DescricaoTicket;CodigoResponsavel;NomeResponsavel;NomePrioridade;TipoTicket;Prioridade;TextoResposta;ApenasInternoResposta;NomeEtapaAtual;NomeStatusAtual;CodigoCliente;NomeCliente;DataUltimaIteracao;QuantidadeIteracoes;DataCriacao;DataPrevisao;DataConclusao;Excluido;DataAbertura;Reaberto;TipoOcorrencia', ...rows].join('\r\n');
const row = (id: number, concluded: boolean, opened = '01/12/2026 09:00:00') =>
  `${id};T;D;11;Victor;Normal;Pergunta;Normal;R;False;${concluded ? 'Fechado' : 'Fazendo'};x;1;C;01/12/2026 10:00:00;1;${opened};;${concluded ? '03/12/2026 06:00:00' : ''};False;${opened};False;Suporte PDV`;

function service(
  opts: { csv?: MailReport | null; wootFail?: boolean; mailboxes?: Mailbox[]; now?: () => Date; coordFile?: string; fechamento?: DesempenhoDeps['fechamento'] } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'desemp-'));
  const fetchCsv = vi.fn(async () => (opts.csv === undefined ? { receivedAt: new Date('2026-12-09T10:00:00Z'), csv: csvOf([row(1, true), row(2, false)]) } : opts.csv));
  const wootFn = vi.fn(async () => {
    if (opts.wootFail) throw new Error('wootdesk http 500');
    return new Map([['Victor', woot()], ['Gabriela', woot({ firstResponse: { ok: 1, total: 10 } })]]);
  });
  const prazoStore = new PrazoStore(join(dir, 'c.json'));
  const reopens = new ReopenTracker(join(dir, 'r.json'));
  const coord = new CoordStore(opts.coordFile ?? join(dir, 'coordenacao.json'));
  const svc = createDesempenhoService({
    loadMailboxes: () => opts.mailboxes ?? [victor, gabriela, rafael, carla, marcos],
    fetchCsv,
    prazo: prazoStore,
    reopens,
    coord,
    woot: wootFn,
    rules: { holidays: [], projectTypes: ['Instalação'] },
    closedStages: ['Feito', 'Pago', 'Fechado'],
    now: opts.now ?? (() => NOW),
    ...(opts.fechamento ? { fechamento: opts.fechamento } : {}),
  });
  return { svc, fetchCsv, wootFn, prazoStore, reopens, coord };
}

describe('desempenho service', () => {
  it('view_for_non_support_is_null', async () => {
    const { svc } = service();
    await svc.refresh();
    expect(svc.viewFor('rafael@mstiautomacao.com.br')).toBeNull();
    expect(svc.viewFor('ninguem@mstiautomacao.com.br')).toBeNull();
    expect(svc.viewFor('victor@mstiautomacao.com.br')?.person).toBe('Victor');
  });

  it('unreadable_mailboxes_gives_null', async () => {
    const { svc } = service({
      mailboxes: new Proxy([], {
        get() {
          throw new Error('cannot read mailboxes file');
        },
      }),
    });
    await svc.refresh();
    expect(svc.viewFor('victor@mstiautomacao.com.br')).toBeNull();
  });

  it('wootdesk_name_maps_to_the_agent', async () => {
    const { svc } = service();
    await svc.refresh();
    const v = svc.viewFor('gabriela@mstiautomacao.com.br')!;
    expect(v.metrics.find((m) => m.id === 'primeiraResposta')!.value).toBe(10);
  });

  it('woot_failure_keeps_last_good_data', async () => {
    const s = service();
    await s.svc.refresh();
    s.wootFn.mockRejectedValueOnce(new Error('wootdesk http 500'));
    await s.svc.refresh();
    expect(s.svc.viewFor('victor@mstiautomacao.com.br')!.metrics.find((m) => m.id === 'primeiraResposta')!.available).toBe(true);
  });

  it('old_wootdesk_data_is_not_shown_as_current', async () => {
    let clock = NOW;
    const s = service({ now: () => clock });
    await s.svc.refresh();
    s.wootFn.mockRejectedValue(new Error('wootdesk http 500'));
    clock = new Date(NOW.getTime() + 31 * 60_000);
    await s.svc.refresh();
    const fr = s.svc.viewFor('victor@mstiautomacao.com.br')!.metrics.find((m) => m.id === 'primeiraResposta')!;
    expect(fr).toMatchObject({ available: false, value: null });
  });

  it('wootdesk_data_from_last_month_is_not_shown', async () => {
    let clock = new Date('2026-11-30T23:55:00-03:00');
    const s = service({ now: () => clock });
    await s.svc.refresh();
    clock = new Date('2026-12-01T00:05:00-03:00');
    const fr = s.svc.viewFor('victor@mstiautomacao.com.br')!.metrics.find((m) => m.id === 'primeiraResposta')!;
    expect(fr.available).toBe(false);
  });

  it('no_csv_yet_marks_prazo_unavailable', async () => {
    const { svc } = service({ csv: null });
    await svc.refresh();
    const v = svc.viewFor('victor@mstiautomacao.com.br')!;
    expect(v.metrics.find((m) => m.id === 'prazo')!.available).toBe(false);
    expect(v.metrics.find((m) => m.id === 'reabertura')!.available).toBe(false);
  });

  it('csv_with_same_receivedAt_is_not_reprocessed', async () => {
    const s = service();
    const update = vi.spyOn(s.prazoStore, 'update');
    await s.svc.refresh();
    await s.svc.refresh();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('csv_feeds_reopen_tracker', async () => {
    const s = service();
    const observe = vi.spyOn(s.reopens, 'observe');
    await s.svc.refresh();
    expect(observe).toHaveBeenCalledWith(
      [
        { id: 1, agent: 'Victor', closed: true },
        { id: 2, agent: 'Victor', closed: false },
      ],
      new Date('2026-12-09T10:00:00Z'),
    );
  });

  it('csv_closed_uses_the_stage_like_the_board', async () => {
    const feito = row(3, false).replace(';Fazendo;', ';Feito;');
    const s = service({ csv: { receivedAt: new Date('2026-12-09T10:00:00Z'), csv: csvOf([feito]) } });
    const observe = vi.spyOn(s.reopens, 'observe');
    await s.svc.refresh();
    expect(observe).toHaveBeenCalledWith([{ id: 3, agent: 'Victor', closed: true }], new Date('2026-12-09T10:00:00Z'));
  });

  it('board_is_used_only_when_ids_match_the_report', async () => {
    const s = service();
    await s.svc.refresh();
    const observe = vi.spyOn(s.reopens, 'observe');
    const opened = new Date('2026-12-01T09:00:00-03:00').toISOString();
    const board = (id: number, stage: string, openedAt = opened): WebTicket => ({ id, agent: 'Victor', stage, openedAt, updatedAt: opened });
    // Same id, other opening time: a different numbering, ignored.
    s.svc.onBoard([board(1, 'Fazendo', '2025-01-01T12:00:00.000Z')]);
    expect(observe).not.toHaveBeenCalled();
    s.svc.onBoard([board(1, 'Fazendo'), board(77, 'Fazer')]);
    expect(observe).toHaveBeenCalledWith([{ id: 1, agent: 'Victor', closed: false }], NOW);
  });

  it('team_view_only_for_managers', async () => {
    const { svc } = service();
    await svc.refresh();
    expect(svc.teamView('victor@mstiautomacao.com.br')).toBeNull();
    expect(svc.teamView('ninguem@mstiautomacao.com.br')).toBeNull();
    expect(svc.teamView('rafael@mstiautomacao.com.br')).not.toBeNull();
  });

  it('team_view_lists_support_people_and_sums_the_team', async () => {
    const { svc } = service();
    await svc.refresh();
    const team = svc.teamView('rafael@mstiautomacao.com.br')!;
    expect(team.people.map((p) => p.person)).toEqual(['Gabriela Rocha', 'Victor']);
    const fr = (v: { metrics: { id: string; value: number | null; cases: number }[] }) => v.metrics.find((m) => m.id === 'primeiraResposta')!;
    // Victor 17/20 + Gabriela 1/10 = 18/30.
    expect(fr(team.equipe)).toMatchObject({ value: 60, cases: 30 });
    expect(team.equipe.person).toBe('Equipe');
    expect(team.equipe.toFinish).toEqual([]);
    expect(team.equipe.satisfacaoMedia).toBe(4.6);
  });

  it('team_view_has_estimates_and_average', async () => {
    const { svc } = service();
    await svc.refresh();
    const team = svc.teamView('rafael@mstiautomacao.com.br')!;
    for (const p of team.people) expect(team.variavel[p.person]).toEqual(estimateVariable(p));
    expect(team.variavel['Victor']).not.toBeNull();
    expect(Object.keys(team.variavel).sort()).toEqual(['Gabriela Rocha', 'Victor']);
    expect(team.mediaVariavel).toBe(teamAverage(Object.values(team.variavel)));
    expect(team.mediaVariavel).not.toBeNull();
  });

  it('technician_view_has_no_estimate', async () => {
    const { svc } = service();
    await svc.refresh();
    const v = svc.viewFor('victor@mstiautomacao.com.br')!;
    expect(v).not.toHaveProperty('variavel');
    expect(v).not.toHaveProperty('mediaVariavel');
  });

  it('refresh_records_team_average_for_the_month', async () => {
    const { svc, coord } = service();
    await svc.refresh();
    const team = svc.teamView('rafael@mstiautomacao.com.br')!;
    const equipe = coord.month('2026-12').equipe!;
    expect(equipe.media).toBe(team.mediaVariavel);
    expect(equipe.pessoas).toEqual({ 'Gabriela Rocha': team.variavel['Gabriela Rocha']!.percent, Victor: team.variavel['Victor']!.percent });
    expect(equipe.at).toBe(NOW.toISOString());
    const victor = svc.teamView('rafael@mstiautomacao.com.br')!.people.find((p) => p.person === 'Victor')!;
    for (const m of victor.metrics) {
      expect(equipe.metas?.['Victor']?.[m.id]).toEqual({ value: m.value, situation: m.situation, fewCases: m.fewCases });
    }
  });

  it('team_average_is_null_when_wootdesk_is_down', async () => {
    const { svc, coord } = service({ wootFail: true });
    await svc.refresh();
    const team = svc.teamView('rafael@mstiautomacao.com.br')!;
    expect(team.variavel).toEqual({ 'Gabriela Rocha': null, Victor: null });
    expect(team.mediaVariavel).toBeNull();
    expect(coord.month('2026-12').equipe).toBeNull();
    expect(svc.coordView('carla@mstiautomacao.com.br')!.estimativa).toBeNull();
  });

  it('wootdesk_outage_at_month_end_keeps_the_recorded_average', async () => {
    let clock = new Date('2026-11-30T23:00:00-03:00');
    const s = service({ now: () => clock });
    await s.svc.refresh();
    const recorded = s.coord.month('2026-11').equipe!;
    expect(recorded.media).not.toBeNull();
    s.wootFn.mockRejectedValue(new Error('wootdesk http 500'));
    clock = new Date('2026-11-30T23:50:00-03:00');
    await s.svc.refresh();
    expect(s.svc.coordView('marcos@mstiautomacao.com.br')!.equipe.media).toBeNull();
    expect(s.coord.month('2026-11').equipe).toEqual(recorded);
    clock = new Date('2026-12-01T00:05:00-03:00');
    await s.svc.refresh();
    expect(s.svc.coordView('marcos@mstiautomacao.com.br', '2026-11')!.equipe).toEqual({ media: recorded.media, at: recorded.at });
  });

  it('mark_save_failure_throws', () => {
    const missingDir = join(mkdtempSync(join(tmpdir(), 'desemp-')), 'nao-existe', 'coordenacao.json');
    const { svc } = service({ coordFile: missingDir });
    expect(() => svc.markDelivery('marcos@mstiautomacao.com.br', { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '' })).toThrow();
    expect(svc.markDelivery('carla@mstiautomacao.com.br', { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '' })).toBe('forbidden');
    expect(svc.markDelivery('marcos@mstiautomacao.com.br', { month: '2026-10', id: 'relatorio', status: 'cumprida', obs: '' })).toBe('invalid');
  });

  it('coord_write_failure_does_not_break_refresh', async () => {
    const { svc, coord } = service();
    vi.spyOn(coord, 'recordTeam').mockImplementation(() => {
      throw new Error('EACCES');
    });
    await expect(svc.refresh()).resolves.toBeUndefined();
    expect(svc.viewFor('victor@mstiautomacao.com.br')!.metrics.find((m) => m.id === 'primeiraResposta')!.available).toBe(true);
  });

  it('board_records_backlog_even_without_matching_ids', async () => {
    const s = service();
    await s.svc.refresh();
    const observe = vi.spyOn(s.reopens, 'observe');
    const board = (id: number, stage: string, openedAt: string): WebTicket => ({ id, agent: 'Victor', stage, openedAt, updatedAt: openedAt });
    s.svc.onBoard([
      board(77, 'Fazer', '2026-11-20T09:00:00-03:00'),
      board(78, 'Fazer', '2026-12-08T09:00:00-03:00'),
      board(79, 'Feito', '2026-11-20T09:00:00-03:00'),
    ]);
    expect(observe).not.toHaveBeenCalled();
    expect(s.coord.month('2026-12').backlog).toEqual({ count: 1, at: NOW.toISOString() });
  });

  it('board_backlog_skips_report_projects', async () => {
    const projeto = row(5, false).replace(/;Suporte PDV$/, ';Instalação');
    const s = service({ csv: { receivedAt: new Date('2026-12-09T10:00:00Z'), csv: csvOf([projeto, row(6, false)]) } });
    await s.svc.refresh();
    const opened = new Date('2026-12-01T09:00:00-03:00').toISOString();
    s.svc.onBoard([5, 6].map((id) => ({ id, agent: 'Victor', stage: 'Fazendo', openedAt: opened, updatedAt: opened })));
    expect(s.coord.month('2026-12').backlog!.count).toBe(1);
  });

  it('coord_view_forbidden_for_others', async () => {
    const { svc } = service();
    await svc.refresh();
    expect(svc.coordView('victor@mstiautomacao.com.br')).toBeNull();
    expect(svc.coordView('rafael@mstiautomacao.com.br')).toBeNull();
    expect(svc.coordView('ninguem@mstiautomacao.com.br')).toBeNull();
    expect(svc.coordView('carla@mstiautomacao.com.br')).not.toBeNull();
    expect(svc.coordView('marcos@mstiautomacao.com.br')).not.toBeNull();
  });

  it('coord_fails_closed_when_register_unreadable', () => {
    const { svc } = service({
      mailboxes: new Proxy([], {
        get() {
          throw new Error('cannot read mailboxes file');
        },
      }),
    });
    expect(svc.coordView('marcos@mstiautomacao.com.br')).toBeNull();
    expect(svc.markDelivery('marcos@mstiautomacao.com.br', { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '' })).toBe('forbidden');
  });

  it('coord_view_previous_month_uses_recorded_average', async () => {
    let clock = new Date('2026-11-30T23:55:00-03:00');
    const s = service({ now: () => clock });
    await s.svc.refresh();
    const recorded = s.coord.month('2026-11').equipe!;
    expect(recorded.media).not.toBeNull();
    clock = new Date('2026-12-01T00:05:00-03:00');
    const atual = s.svc.coordView('marcos@mstiautomacao.com.br')!;
    expect(atual.months).toEqual(['2026-12', '2026-11']);
    expect(atual.month).toBe('2026-12');
    expect(atual.equipe).toEqual({ media: null, at: clock.toISOString() });
    const anterior = s.svc.coordView('marcos@mstiautomacao.com.br', '2026-11')!;
    expect(anterior.month).toBe('2026-11');
    expect(anterior.equipe).toEqual({ media: recorded.media, at: recorded.at });
  });

  it('coord_view_other_month_falls_back_to_current', async () => {
    const { svc } = service();
    expect(svc.coordView('marcos@mstiautomacao.com.br', '2026-10')!.month).toBe('2026-12');
    expect(svc.coordView('marcos@mstiautomacao.com.br', 'lixo')!.month).toBe('2026-12');
  });

  it('estimate_counts_only_fulfilled_deliveries', () => {
    const { svc, coord } = service();
    const at = new Date('2026-11-30T20:00:00-03:00');
    coord.recordTeam('2026-11', 80, {}, at);
    coord.mark('2026-11', 'relatorio', 'cumprida', '', marcos.email, at);
    coord.mark('2026-11', 'treinamentos', 'cumprida', '', marcos.email, at);
    coord.mark('2026-11', 'implantacao', 'nao_cumprida', '', marcos.email, at);
    const v = svc.coordView('carla@mstiautomacao.com.br', '2026-11')!;
    expect(v.estimativa).toBe(65);
    expect(v.pendente).toBe(12.5);
    expect(v.entregas.map((e) => e.id)).toEqual(['relatorio', 'treinamentos', 'implantacao', 'backlog']);
  });

  it('coordinator_who_is_also_partner_cannot_mark_own_deliveries', () => {
    const both: Mailbox = { ...carla, socio: true };
    const { svc } = service({ mailboxes: [victor, gabriela, rafael, both, marcos] });
    expect(svc.markDelivery(both.email, { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '' })).toBe('forbidden');
    expect(svc.coordView(both.email)!.canMark).toBe(false);
    expect(svc.coordView(marcos.email)!.canMark).toBe(true);
  });

  it('coordinator_cannot_mark', () => {
    const { svc, coord } = service();
    expect(svc.markDelivery('carla@mstiautomacao.com.br', { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '' })).toBe('forbidden');
    expect(svc.markDelivery('rafael@mstiautomacao.com.br', { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '' })).toBe('forbidden');
    // Not a partner: forbidden even with invalid input.
    expect(svc.markDelivery('carla@mstiautomacao.com.br', { month: '1999-01', id: 'x' as never, status: 'x' as never, obs: '' })).toBe('forbidden');
    expect(coord.month('2026-12').entregas.relatorio.status).toBe('pendente');
    expect(svc.coordView('carla@mstiautomacao.com.br')!.canMark).toBe(false);
  });

  it('partner_marks_and_name_is_shown', () => {
    const { svc, coord } = service();
    const info = vi.spyOn(logger, 'info');
    const segredo = 'texto que nunca vai para o log';
    expect(svc.markDelivery('Marcos@mstiautomacao.com.br', { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: `  ${segredo}  ` })).toBe('ok');
    expect(info).toHaveBeenCalledWith({ by: 'marcos@mstiautomacao.com.br', month: '2026-12', id: 'relatorio', status: 'cumprida' }, expect.any(String));
    expect(JSON.stringify(info.mock.calls)).not.toContain(segredo);
    info.mockRestore();
    coord.mark('2026-12', 'treinamentos', 'nao_cumprida', '', 'antigo@mstiautomacao.com.br', NOW);
    const v = svc.coordView('carla@mstiautomacao.com.br')!;
    expect(v.entregas[0]).toEqual({ id: 'relatorio', status: 'cumprida', obs: segredo, by: 'Marcos', at: NOW.toISOString() });
    expect(v.entregas[1]!.by).toBe('antigo@mstiautomacao.com.br');
    expect(v.entregas[2]).toEqual({ id: 'implantacao', status: 'pendente', obs: '', by: null, at: null });
    expect(svc.coordView('marcos@mstiautomacao.com.br')!.canMark).toBe(true);
  });

  it('invalid_marks_are_rejected', () => {
    const { svc, coord } = service();
    const mark = (over: Record<string, unknown>) =>
      svc.markDelivery('marcos@mstiautomacao.com.br', { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '', ...over } as never);
    expect(mark({ month: '2026-10' })).toBe('invalid');
    expect(mark({ obs: 'a'.repeat(201) })).toBe('invalid');
    expect(mark({ status: 'x' })).toBe('invalid');
    expect(mark({ id: 'x' })).toBe('invalid');
    expect(mark({ obs: 'linha\noutra' })).toBe('invalid');
    expect(mark({ obs: 'linha\routra' })).toBe('invalid');
    expect(coord.month('2026-12').entregas.relatorio.status).toBe('pendente');
    expect(mark({ month: '2026-11', obs: 'a'.repeat(200) })).toBe('ok');
  });

  it('january_backlog_is_adjustment', () => {
    const { svc, coord } = service({ now: () => new Date('2027-01-10T12:00:00-03:00') });
    coord.recordBacklog('2026-12', 5, new Date('2026-12-31T20:00:00-03:00'));
    coord.recordBacklog('2027-01', 3, new Date('2027-01-10T11:00:00-03:00'));
    const jan = svc.coordView('marcos@mstiautomacao.com.br')!;
    expect(jan.months).toEqual(['2027-01', '2026-12']);
    expect(jan.backlog).toEqual({ count: 3, at: new Date('2027-01-10T11:00:00-03:00').toISOString(), previous: 5, ajuste: true });
    const dez = svc.coordView('marcos@mstiautomacao.com.br', '2026-12')!;
    expect(dez.backlog).toEqual({ count: 5, at: new Date('2026-12-31T20:00:00-03:00').toISOString(), previous: null, ajuste: false });
  });

  describe('fechamento ao financeiro', () => {
    const MARCOS = 'marcos@mstiautomacao.com.br';
    type Svc = ReturnType<typeof service>['svc'];
    /** Sends the way the screen does: preview first, then confirm with its version. */
    const sendVia = async (svc: Svc, email: string) => {
      const p = svc.previewFechamento(email);
      return svc.sendFechamento(email, typeof p === 'object' ? p.versao : '');
    };
    function ready(opts: { mailboxes?: Mailbox[]; send?: (m: FechamentoMessage) => Promise<void>; now?: () => Date } = {}) {
      const sent: FechamentoMessage[] = [];
      const send = opts.send ?? (async (m: FechamentoMessage) => void sent.push(m));
      const s = service({ ...(opts.mailboxes ? { mailboxes: opts.mailboxes } : {}), ...(opts.now ? { now: opts.now } : {}), fechamento: { to: 'Financeiro@mstiautomacao.com.br', send } });
      s.coord.recordTeam('2026-11', 80, { Victor: 90, 'Gabriela Rocha': 70, Thiago: null }, new Date('2026-11-30T20:00:00-03:00'), {
        Victor: { prazo: { value: 91, situation: 'atingida', fewCases: false } },
      });
      const marks = { relatorio: 'cumprida', treinamentos: 'cumprida', implantacao: 'nao_cumprida', backlog: 'cumprida' } as const;
      for (const [id, status] of Object.entries(marks)) s.coord.mark('2026-11', id as never, status, id === 'implantacao' ? 'atrasou <cliente>' : '', MARCOS, new Date('2026-12-02T10:00:00-03:00'));
      return { ...s, sent };
    }

    it('can_send_only_partner_on_previous_month', () => {
      const { svc } = ready();
      expect(svc.coordView(MARCOS)!.canSend).toBe(false);
      expect(svc.coordView(MARCOS, '2026-11')!.canSend).toBe(true);
      expect(svc.coordView('carla@mstiautomacao.com.br', '2026-11')!.canSend).toBe(false);
      expect(service().svc.coordView(MARCOS, '2026-11')!.canSend).toBe(false);
    });

    it('sends_closed_month_and_records_it', async () => {
      const { svc, sent, coord } = ready();
      expect(await sendVia(svc, 'Marcos@mstiautomacao.com.br')).toBe('ok');
      expect(sent).toHaveLength(1);
      const m = sent[0]!;
      expect(m).toMatchObject({ to: 'financeiro@mstiautomacao.com.br', cc: MARCOS, replyTo: MARCOS });
      expect(m.subject).toContain('novembro de 2026');
      // 50% of 80 + 3 deliveries x 12.5
      expect(m.text).toContain('Total da coordenação: 77,5%');
      expect(m.text).toContain('- Victor: no prazo 91% ✔');
      expect(m.text).toContain('variável 90%');
      expect(m.text).toMatch(/- Thiago: no prazo sem dados.*variável sem dados/);
      expect(m.text).toContain('Coordenação (Carla)');
      expect(m.html).toContain('atrasou &#60;cliente&#62;');
      expect(m.html).not.toContain('<cliente>');
      expect(coord.month('2026-11').envio).toEqual({ by: MARCOS, at: NOW.toISOString() });
      expect(svc.coordView(MARCOS, '2026-11')!.envio).toEqual({ by: 'Marcos', at: NOW.toISOString() });
    });

    it('preview_matches_what_is_sent', async () => {
      const { svc, sent } = ready();
      const p = svc.previewFechamento(MARCOS);
      expect(p).toMatchObject({ to: 'financeiro@mstiautomacao.com.br', cc: MARCOS });
      expect(await svc.sendFechamento(MARCOS, typeof p === 'object' ? p.versao : '')).toBe('ok');
      expect(typeof p === 'object' && p.subject).toBe(sent[0]!.subject);
      expect(typeof p === 'object' && p.html).toBe(sent[0]!.html);
    });

    it('send_refuses_stale_preview', async () => {
      const { svc, sent, coord } = ready();
      const before = svc.previewFechamento(MARCOS);
      coord.mark('2026-11', 'implantacao', 'nao_cumprida', 'outra obs', MARCOS, NOW);
      expect(await svc.sendFechamento(MARCOS, typeof before === 'object' ? before.versao : '')).toBe('previa_desatualizada');
      expect(sent).toHaveLength(0);
      expect(await sendVia(svc, MARCOS)).toBe('ok');
    });

    it('preview_version_ignores_the_clock', async () => {
      let clock = NOW;
      const { svc } = ready({ now: () => clock });
      const p = svc.previewFechamento(MARCOS);
      clock = new Date(NOW.getTime() + 5 * 60_000);
      expect(await svc.sendFechamento(MARCOS, typeof p === 'object' ? p.versao : '')).toBe('ok');
    });

    it('preview_does_not_send_or_record', () => {
      const { svc, sent, coord } = ready();
      svc.previewFechamento(MARCOS);
      expect(sent).toHaveLength(0);
      expect(coord.month('2026-11').envio).toBeNull();
    });

    it('preview_refuses_like_send', () => {
      const { svc, coord } = ready();
      expect(svc.previewFechamento('carla@mstiautomacao.com.br')).toBe('forbidden');
      coord.mark('2026-11', 'relatorio', 'pendente', '', MARCOS, NOW);
      expect(svc.previewFechamento(MARCOS)).toBe('entregas_pendentes');
      const b = service({ now: () => JAN, fechamento: { to: 'financeiro@mstiautomacao.com.br', send: async () => undefined } });
      markAll(b.coord, '2026-12');
      expect(b.svc.previewFechamento(MARCOS)).toBe('sem_equipe');
    });

    const JAN = new Date('2027-01-05T10:00:00-03:00');
    const markAll = (coord: ReturnType<typeof service>['coord'], month: string): void => {
      for (const id of ['relatorio', 'treinamentos', 'implantacao', 'backlog'] as const) coord.mark(month, id, id === 'backlog' ? 'nao_cumprida' : 'cumprida', '', MARCOS, NOW);
    };

    it('month_before_team_records_sends_without_team', async () => {
      const sent: FechamentoMessage[] = [];
      const s = service({ fechamento: { to: 'financeiro@mstiautomacao.com.br', send: async (m) => void sent.push(m) } });
      markAll(s.coord, '2026-11');
      expect(s.svc.coordView(MARCOS, '2026-11')!.envioSemEquipe).toBe(true);
      expect(await sendVia(s.svc, MARCOS)).toBe('ok');
      expect(sent[0]!.text).toContain('não foram guardados pelo painel');
      expect(sent[0]!.text).toContain('Total da coordenação: só as entregas, 37,5%; falta a fatia da equipe');
      expect(s.coord.month('2026-11').envio).toEqual({ by: MARCOS, at: NOW.toISOString() });
    });

    it('month_after_team_records_still_needs_team', () => {
      const s = service({ now: () => JAN, fechamento: { to: 'financeiro@mstiautomacao.com.br', send: async () => undefined } });
      markAll(s.coord, '2026-12');
      expect(s.svc.coordView(MARCOS, '2026-12')!.envioSemEquipe).toBe(false);
      expect(s.svc.previewFechamento(MARCOS)).toBe('sem_equipe');
      expect(ready().svc.coordView(MARCOS, '2026-11')!.envioSemEquipe).toBe(false);
    });

    it('no_cc_when_finance_sends_it', async () => {
      const fin: Mailbox = { ...marcos, email: 'financeiro@mstiautomacao.com.br', name: 'Karen' };
      const { svc, sent } = ready({ mailboxes: [victor, carla, fin] });
      expect(await sendVia(svc, fin.email)).toBe('ok');
      expect(sent[0]!.cc).toBeUndefined();
    });

    it('refuses_coordinator_and_others', async () => {
      const { svc, sent } = ready();
      expect(await sendVia(svc, 'carla@mstiautomacao.com.br')).toBe('forbidden');
      expect(await sendVia(svc, 'victor@mstiautomacao.com.br')).toBe('forbidden');
      expect(await sendVia(service().svc, MARCOS)).toBe('forbidden');
      expect(sent).toHaveLength(0);
    });

    it('refuses_pending_deliveries_or_missing_team', async () => {
      const a = ready();
      a.coord.mark('2026-11', 'backlog', 'pendente', '', MARCOS, NOW);
      expect(await sendVia(a.svc, MARCOS)).toBe('entregas_pendentes');
      const b = service({ now: () => JAN, fechamento: { to: 'financeiro@mstiautomacao.com.br', send: async () => undefined } });
      markAll(b.coord, '2026-12');
      expect(await sendVia(b.svc, MARCOS)).toBe('sem_equipe');
      expect(a.sent).toHaveLength(0);
    });

    it('send_failure_throws_and_records_nothing', async () => {
      const { svc, coord } = ready({ send: async () => { throw new Error('smtp down'); } });
      await expect(sendVia(svc, MARCOS)).rejects.toThrow('smtp down');
      expect(coord.month('2026-11').envio).toBeNull();
    });
  });
});
