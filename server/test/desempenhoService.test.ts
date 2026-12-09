import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Mailbox } from '../src/collectors/bomcontroleMailboxes.js';
import type { MailReport } from '../src/collectors/bomcontroleReport.js';
import type { WebTicket } from '../src/collectors/bomcontroleWeb.js';
import type { PrazoResult } from '../src/desempenho/prazo.js';
import { PrazoStore } from '../src/desempenho/prazoStore.js';
import { ReopenTracker } from '../src/desempenho/reopens.js';
import { buildView, createDesempenhoService } from '../src/desempenho/service.js';
import type { WootdeskPersonStats } from '../src/desempenho/wootdeskStats.js';

const victor: Mailbox = { email: 'victor@mstiautomacao.com.br', pass: '', name: 'Victor', role: 'tecnico', suporte: true, gestor: false };
const gabriela: Mailbox = { email: 'gabriela@mstiautomacao.com.br', pass: '', name: 'Gabriela Rocha', role: 'tecnico', suporte: true, gestor: false, wootdeskName: 'Gabriela' };
const rafael: Mailbox = { email: 'rafael@mstiautomacao.com.br', pass: '', name: 'Rafael', role: 'tecnico', suporte: false, gestor: true };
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

function service(opts: { csv?: MailReport | null; wootFail?: boolean; mailboxes?: Mailbox[]; now?: () => Date } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'desemp-'));
  const fetchCsv = vi.fn(async () => (opts.csv === undefined ? { receivedAt: new Date('2026-12-09T10:00:00Z'), csv: csvOf([row(1, true), row(2, false)]) } : opts.csv));
  const wootFn = vi.fn(async () => {
    if (opts.wootFail) throw new Error('wootdesk http 500');
    return new Map([['Victor', woot()], ['Gabriela', woot({ firstResponse: { ok: 1, total: 10 } })]]);
  });
  const prazoStore = new PrazoStore(join(dir, 'c.json'));
  const reopens = new ReopenTracker(join(dir, 'r.json'));
  const svc = createDesempenhoService({
    loadMailboxes: () => opts.mailboxes ?? [victor, gabriela, rafael],
    fetchCsv,
    prazo: prazoStore,
    reopens,
    woot: wootFn,
    rules: { holidays: [], projectTypes: ['Instalação'] },
    closedStages: ['Feito', 'Pago', 'Fechado'],
    now: opts.now ?? (() => NOW),
  });
  return { svc, fetchCsv, wootFn, prazoStore, reopens };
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
});
