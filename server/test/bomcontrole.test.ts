import { describe, expect, it, vi } from 'vitest';
import { buildBomControleData, createBomControleCollector, type MailboxSync } from '../src/collectors/bomcontrole.js';
import { parseTicketMail, titleKey, type TicketEvent } from '../src/collectors/bomcontroleEvents.js';
import { parseReport, type ReportSnapshot } from '../src/collectors/bomcontroleReport.js';
import { ticketsFromEtapas, type WebTicket } from '../src/collectors/bomcontroleWeb.js';
import { EventLog } from '../src/collectors/bomcontroleLog.js';
import type { Mailbox } from '../src/collectors/bomcontroleMailboxes.js';

const page = (title: string, body: string): string =>
  `<html><head><title>{{TITULO}}</title></head><body><a href="https://x/4428">#SDK&nbsp;-&nbsp;4428</a>&nbsp; ${title}<p>${body}</p>Desenvolvido por <a href="#">x</a></body></html>`;

const mail = (subject: string, body: string, to = ['rafael@mstiautomacao.com.br']) => ({
  messageId: "<id@x>",
  date: new Date('2026-11-25T17:51:31Z'),
  subject,
  to,
  html: page('Titulo Secreto Cliente X', body),
});

describe('parseTicketMail', () => {
  it('reads_ticket_number_kind_and_drops_title_and_comment_text', () => {
    const e = parseTicketMail(mail('#SDK-4428 Titulo Secreto Cliente X  (Ticket Criado)', 'Criado por: Rodrigo'))!;
    expect(e).toMatchObject({ ticket: 4428, kind: 'created', to: ['rafael@mstiautomacao.com.br'] });
    expect(JSON.stringify(e)).not.toMatch(/Secreto|Cliente X|Rodrigo/);
  });

  it('reads_stage_change_ignoring_the_follower_notice', () => {
    const e = parseTicketMail(mail('#SDK-1 T (Status Alterado)', 'Alterado por: Victor Etapa alterado de Parado para Feito Seguidor Rafael adicionado'))!;
    expect(e.kind).toBe('status');
    expect(e.stage).toBe('Feito');
  });

  it('reads_multiword_stage_and_agent_change', () => {
    const s = parseTicketMail(mail('#SDK-1 T (Status Alterado)', 'Etapa alterado de Fazer para Aguardando Resp Cliente'))!;
    expect(s.stage).toBe('Aguardando Resp Cliente');
    const a = parseTicketMail(mail('#SDK-1 T (Ticket Alterado)', 'Alterado por: Karen Agente alterado de Karen para Rafael'))!;
    expect(a.agent).toBe('Rafael');
  });

  it('keeps_parentheses_in_the_title_out_of_the_event_name', () => {
    expect(parseTicketMail(mail('#SDK-9 Atualização (2610) LA VIOLLA (Ticket Criado)', 'x'))?.kind).toBe('created');
  });

  it('ignores_mail_that_is_not_a_ticket_notification', () => {
    expect(parseTicketMail(mail('#SDK-3986 Envio de teste', 'x'))).toBeNull();
    expect(parseTicketMail(mail('Novidades de novembro', 'x'))).toBeNull();
  });
});

const box = (email: string, name: string, role: Mailbox['role'] = 'tecnico', pass = 'p'): Mailbox => ({ email, name, role, pass });
const mailboxes = [
  box('rafael@mstiautomacao.com.br', 'Rafael'),
  box('victor@mstiautomacao.com.br', 'Victor'),
  box('comercial@mstiautomacao.com.br', 'Comercial', 'apoio'),
];
const ev = (id: string, at: string, ticket: number, kind: TicketEvent['kind'], extra: Partial<TicketEvent> = {}): TicketEvent => ({
  id,
  at,
  ticket,
  key: titleKey(`titulo ${ticket}`),
  kind,
  to: ['rafael@mstiautomacao.com.br'],
  ...extra,
});
const NOW = new Date('2026-11-25T20:00:00Z'); // 17:00 in São Paulo

describe('buildBomControleData', () => {
  const events = [
    ev('1', '2026-11-25T12:00:00Z', 1, 'created'),
    ev('2', '2026-11-25T13:00:00Z', 1, 'status', { stage: 'Fazendo' }),
    ev('3', '2026-11-25T12:00:00Z', 2, 'created', { to: ['victor@mstiautomacao.com.br', 'comercial@mstiautomacao.com.br'] }),
    ev('4', '2026-11-25T14:00:00Z', 2, 'status', { stage: 'Feito' }),
    ev('5', '2026-11-24T12:00:00Z', 3, 'created'),
    ev('6', '2026-11-25T15:00:00Z', 3, 'changed', { agent: 'Victor' }),
    ev('7', '2026-11-25T16:00:00Z', 4, 'comment'), // never seen being created or moved: stage unknown
  ];
  const d = buildBomControleData(events, { closedStages: ['Feito', 'Pago'], mailboxes, now: NOW });

  it('counts_known_tickets_that_are_not_in_a_closed_stage', () => {
    expect(d.open).toBe(2);
    expect(d.byStage).toEqual([
      { stage: 'Fazendo', count: 1 },
      { stage: 'Fazer', count: 1 },
    ]);
  });

  it('assigns_by_single_technician_recipient_and_follows_agent_changes', () => {
    expect(d.byAgent).toEqual([
      { name: 'Rafael', open: 1 },
      { name: 'Victor', open: 1 },
    ]);
  });

  it('gives_every_technician_a_row_with_all_their_non_archived_tickets_by_stage', () => {
    expect(d.agents).toEqual([
      {
        name: 'Victor',
        stages: [
          { stage: 'Fazer', count: 1 },
          { stage: 'Feito', count: 1 },
        ],
      },
      { name: 'Rafael', stages: [{ stage: 'Fazendo', count: 1 }] },
    ]);
  });

  it('lists_finished_tickets_by_stage_apart_from_open_ones', () => {
    expect(d.finished).toEqual([{ stage: 'Feito', count: 1 }]);
  });

  it('counts_tickets_created_today_in_sao_paulo_time', () => {
    expect(d.periods.today).toMatchObject({ from: '2026-11-25', to: '2026-11-25', opened: 2 });
  });

  it('counts_tickets_that_reached_a_closed_stage_in_the_period_by_the_agent_who_had_them', () => {
    expect(d.periods.today.closed).toBe(1);
    expect(d.periods.today.byAgent).toEqual([
      { name: 'Victor', opened: 1, closed: 1 },
      { name: 'Rafael', opened: 1, closed: 0 },
    ]);
  });

  it('builds_yesterday_week_and_month_windows', () => {
    expect(d.periods.yesterday).toMatchObject({ from: '2026-11-24', to: '2026-11-24', opened: 1, closed: 0 });
    expect(d.periods.week).toMatchObject({ from: '2026-11-19', to: '2026-11-25', opened: 3, closed: 1 });
    expect(d.periods.month.from).toBe('2026-10-27');
  });

  it('forgets_a_closing_when_the_ticket_is_reopened', () => {
    const r = buildBomControleData(
      [ev('1', '2026-11-25T12:00:00Z', 1, 'created'), ev('2', '2026-11-25T13:00:00Z', 1, 'status', { stage: 'Feito' }), ev('3', '2026-11-25T14:00:00Z', 1, 'status', { stage: 'Fazendo' })],
      { closedStages: ['Feito'], mailboxes, now: NOW },
    );
    expect(r.periods.today.closed).toBe(0);
    expect(r.open).toBe(1);
  });

  it('reports_the_last_event_and_no_report', () => {
    expect(d.reportAt).toBeNull();
    expect(d.lastEventAt).toBe('2026-11-25T16:00:00Z');
  });

  it('does_not_list_support_users_as_agents', () => {
    const t = buildBomControleData([ev('1', '2026-11-25T12:00:00Z', 1, 'created'), ev('2', '2026-11-25T12:01:00Z', 1, 'changed', { agent: 'Comercial' })], { closedStages: [], mailboxes, now: NOW });
    expect(t.open).toBe(1);
    expect(t.byAgent).toEqual([]);
  });

  it('is_empty_without_events', () => {
    expect(buildBomControleData([], { closedStages: [], mailboxes, now: NOW })).toMatchObject({ open: 0, lastEventAt: null, reportAt: null, liveAt: null });
  });
});

describe('createBomControleCollector', () => {
  const deps = (sync: MailboxSync, list: Mailbox[] = mailboxes) => ({
    loadMailboxes: () => list,
    sync,
    log: new EventLog(null),
    closedStages: ['Feito'],
    now: () => NOW,
    syncEveryMs: 60_000,
  });

  it('merges_the_copies_of_one_notification_received_by_several_mailboxes', async () => {
    const sync: MailboxSync = async () => ({ events: [ev('same', '2026-11-25T12:00:00Z', 1, 'created')], cursor: { uidValidity: '1', lastUid: 5 } });
    const data = await createBomControleCollector(deps(sync)).collect();
    expect(data.open).toBe(1);
  });

  it('skips_mailboxes_without_password_and_survives_one_failing', async () => {
    const sync = vi.fn<MailboxSync>(async (m) => {
      if (m.email.startsWith('victor')) throw new Error('login failed');
      return { events: [ev('a', '2026-11-25T12:00:00Z', 1, 'created')], cursor: { uidValidity: '1', lastUid: 1 } };
    });
    const list = [...mailboxes, box('x@mstiautomacao.com.br', 'X', 'tecnico', '')];
    const data = await createBomControleCollector(deps(sync, list)).collect();
    expect(sync).toHaveBeenCalledTimes(3);
    expect(data.open).toBe(1);
  });

  it('fails_when_every_mailbox_fails_or_none_has_a_password', async () => {
    await expect(createBomControleCollector(deps(async () => Promise.reject(new Error('down')))).collect()).rejects.toThrow(/every mailbox/);
    await expect(createBomControleCollector(deps(vi.fn(), [box('a@mstiautomacao.com.br', 'A', 'tecnico', '')])).collect()).rejects.toThrow(/no mailbox/);
  });

  it('reads_mailboxes_at_most_once_per_interval_and_passes_the_saved_cursor', async () => {
    const sync = vi.fn<MailboxSync>(async () => ({ events: [], cursor: { uidValidity: '1', lastUid: 9 } }));
    const c = createBomControleCollector(deps(sync));
    await c.collect();
    await c.collect();
    expect(sync).toHaveBeenCalledTimes(3); // 3 mailboxes, one round
    expect(sync.mock.calls[0]![1]).toBeUndefined();
  });
});

const REPORT_CSV = [
  'Tickets por agente - ServiceDesk BomControle;;;;;;;;;;;;',
  'Agente;;Victor;;;;;;;;;;',
  'Abertura;;;Título;Cliente;;Prioridade;Etapa atual;;Conclusão;;Prioridade;Tipo Ocorrência',
  '03/11/2026 13:42:02;;;Atualização para 2610 - La Violla;Cliente A;;Normal;;Fechado;;06/11/2026 06:00:20;Normal;',
  '24/11/2026 10:00:00;;;Troca de CNPJ;Cliente B;;Alta;;Fazendo;;;Alta;',
  '24/11/2026 11:00:00;;;Instalação Caixa;Cliente C;;Normal;;Fazer;;;Normal;',
  'Agente;;Rildo;;;;;;;;;;',
  'Abertura;;;Título;Cliente;;Prioridade;Etapa atual;;Conclusão;;Prioridade;Tipo Ocorrência',
  '20/11/2026 09:00:00;;;Licença PDV;Cliente D;;Normal;;Parado;;;Normal;',
].join('\r\n');
const REPORT_SENT = new Date('2026-11-25T03:00:20Z'); // 00:00 in São Paulo

describe('parseReport', () => {
  const r = parseReport(REPORT_CSV, REPORT_SENT);

  it('reads_agent_stage_and_dates_in_sao_paulo_time_without_keeping_titles', () => {
    expect(r.rows).toHaveLength(4);
    expect(r.rows[0]).toMatchObject({ agent: 'Victor', stage: 'Fechado', openedAt: '2026-11-03T16:42:02.000Z', closedAt: '2026-11-06T09:00:20.000Z' });
    expect(r.rows[3]).toMatchObject({ agent: 'Rildo', stage: 'Parado' });
    expect(JSON.stringify(r)).not.toMatch(/Violla|Cliente|CNPJ/);
  });

  it('rejects_anything_that_is_not_the_agent_report', () => {
    expect(() => parseReport('a;b\r\n1;2', REPORT_SENT)).toThrow(/unexpected report/);
  });
});

describe('report plus events', () => {
  const report: ReportSnapshot = parseReport(REPORT_CSV, REPORT_SENT);
  const key = (title: string) => titleKey(title);
  const e2 = (id: string, at: string, ticket: number, title: string, kind: TicketEvent['kind'], extra: Partial<TicketEvent> = {}): TicketEvent => ({
    id,
    at,
    ticket,
    key: key(title),
    kind,
    to: ['victor@mstiautomacao.com.br'],
    ...extra,
  });
  const run = (events: TicketEvent[]) => buildBomControleData(events, { closedStages: ['Feito', 'Pago', 'Fechado'], mailboxes, now: NOW, report });

  it('starts_from_the_report_and_ignores_events_older_than_it', () => {
    const d = run([e2('old', '2026-11-24T20:00:00Z', 90, 'Troca de CNPJ', 'status', { stage: 'Feito' })]);
    expect(d.open).toBe(3);
    expect(d.reportAt).toBe('2026-11-25T03:00:20.000Z');
    expect(d.byStage).toEqual([
      { stage: 'Fazendo', count: 1 },
      { stage: 'Fazer', count: 1 },
      { stage: 'Parado', count: 1 },
    ]);
  });

  it('applies_a_later_event_to_the_report_row_with_the_same_title', () => {
    const d = run([e2('a', '2026-11-25T12:00:00Z', 90, 'troca de cnpj', 'status', { stage: 'Feito' })]);
    expect(d.open).toBe(2);
    expect(d.periods.today.closed).toBe(1);
    expect(d.periods.today.byAgent).toContainEqual({ name: 'Victor', opened: 0, closed: 1 });
  });

  it('follows_the_ticket_number_after_the_first_match_and_moves_the_agent', () => {
    const d = run([
      e2('a', '2026-11-25T12:00:00Z', 91, 'Instalação Caixa', 'changed', { agent: 'Thiago' }),
      e2('b', '2026-11-25T13:00:00Z', 91, 'qualquer outro', 'status', { stage: 'Fazendo' }),
    ]);
    expect(d.byAgent).toContainEqual({ name: 'Thiago', open: 1 });
    expect(d.byStage).toContainEqual({ stage: 'Fazendo', count: 2 });
  });

  it('adds_tickets_created_after_the_report_and_counts_them_as_opened_today', () => {
    const d = run([e2('n', '2026-11-25T14:00:00Z', 92, 'Ticket novo', 'created')]);
    expect(d.open).toBe(4);
    expect(d.periods.today.opened).toBe(1);
  });

  it('counts_report_openings_and_closings_in_the_period_windows', () => {
    const d = run([]);
    expect(d.periods.yesterday.opened).toBe(2);
    expect(d.periods.month.closed).toBe(1);
  });
});

describe('ticketsFromEtapas', () => {
  it('flattens_stages_converts_sao_paulo_times_and_drops_titles_and_clients', () => {
    const rows = [
      {
        NomeEtapa: 'Fazendo',
        TotalTicketsEtapa: 1,
        Tickets: [{ Id: 7, NomeAgente: ' Victor ', DataAbertura: '2026-11-25T14:52:22', DataAtualizacao: '2026-11-25T14:54:20.78337', Titulo: 'Segredo', NomeCliente: 'Cliente X' }],
      },
      { NomeEtapa: 'Fazer', TotalTicketsEtapa: 1, Tickets: [{ Id: 8, NomeAgente: null, DataAbertura: '2026-11-25T09:00:00', DataAtualizacao: '2026-11-25T09:00:00' }] },
    ];
    const t = ticketsFromEtapas(rows as never);
    expect(t).toEqual([
      { id: 7, agent: 'Victor', stage: 'Fazendo', openedAt: '2026-11-25T17:52:22.000Z', updatedAt: '2026-11-25T17:54:20.000Z' },
      { id: 8, agent: null, stage: 'Fazer', openedAt: '2026-11-25T12:00:00.000Z', updatedAt: '2026-11-25T12:00:00.000Z' },
    ]);
    expect(JSON.stringify(t)).not.toMatch(/Segredo|Cliente X/);
  });
});

describe('live board tickets', () => {
  const w = (id: number, agent: string | null, stage: string, openedAt: string, updatedAt = openedAt): WebTicket => ({ id, agent, stage, openedAt, updatedAt });
  const live = {
    at: '2026-11-25T20:00:00.000Z',
    tickets: [
      w(1, 'Victor', 'Fazendo', '2026-11-25T13:00:00Z'),
      w(2, 'Victor', 'Feito', '2026-11-20T13:00:00Z', '2026-11-25T15:00:00Z'),
      w(3, 'Rafael', 'Fechado', '2026-11-24T13:00:00Z', '2026-11-25T09:00:00Z'),
      w(4, null, 'Fazer', '2026-11-25T14:00:00Z'),
    ],
  };
  const d = buildBomControleData([ev('x', '2026-11-25T18:00:00Z', 99, 'created')], { closedStages: ['Feito', 'Pago', 'Fechado'], mailboxes, now: NOW, live });

  it('replaces_report_and_events_with_the_board_state', () => {
    expect(d.liveAt).toBe('2026-11-25T20:00:00.000Z');
    expect(d.open).toBe(2);
    expect(d.finished).toEqual([{ stage: 'Feito', count: 1 }]);
  });

  it('counts_openings_by_opening_date_and_dates_a_closing_to_when_the_technician_finished', () => {
    // #3 is archived (Fechado) at 09:00 on 25/11, so it was finished on 23/11; #2 was marked Feito on 25/11.
    expect(d.periods.today).toMatchObject({ opened: 2, closed: 1 });
    expect(d.periods.week.closed).toBe(2);
    expect(d.periods.today.byAgent).toContainEqual({ name: 'Victor', opened: 1, closed: 1 });
    expect(d.periods.yesterday).toMatchObject({ opened: 1, closed: 0 });
  });

  it('lists_every_technician_even_without_tickets_and_leaves_unassigned_out_of_rows', () => {
    expect(d.agents.map((a) => a.name).sort()).toEqual(['Rafael', 'Victor']);
    expect(d.agents.find((a) => a.name === 'Victor')?.stages).toEqual(expect.arrayContaining([{ stage: 'Fazendo', count: 1 }, { stage: 'Feito', count: 1 }]));
  });
});

describe('ticket numbers behind the counts', () => {
  const w = (id: number, agent: string | null, stage: string, openedAt: string, updatedAt = openedAt): WebTicket => ({ id, agent, stage, openedAt, updatedAt });
  const live = {
    at: '2026-11-25T20:00:00.000Z',
    tickets: [
      w(301, 'Victor', 'Parado', '2025-09-09T20:00:00Z'),
      w(10, 'Victor', 'Fazendo', '2026-11-25T13:00:00Z'),
      w(12, 'Victor', 'Fazendo', '2026-11-25T14:00:00Z'),
      w(11, 'Victor', 'Feito', '2026-11-20T13:00:00Z', '2026-11-25T15:00:00Z'),
      w(5, 'Comercial', 'Fazer', '2026-11-25T14:00:00Z'),
      w(3, 'Rafael', 'Fechado', '2026-11-24T13:00:00Z', '2026-11-25T09:00:00Z'),
    ],
  };
  const d = buildBomControleData([], { closedStages: ['Feito', 'Pago', 'Fechado'], mailboxes, now: NOW, live });

  it('lists_each_technician_stage_newest_first_and_leaves_support_and_archived_out', () => {
    expect(d.ticketIds.byAgentStage).toEqual({ Victor: { Parado: [301], Fazendo: [12, 10], Feito: [11] } });
  });

  it('lists_open_and_finished_tickets_matching_their_counts', () => {
    expect(d.ticketIds.open).toEqual([301, 12, 10, 5]);
    expect(d.ticketIds.open).toHaveLength(d.open);
    expect(d.ticketIds.finished).toEqual([11]);
  });

  it('lists_opened_and_closed_in_each_period_overall_and_by_agent', () => {
    expect(d.ticketIds.periods.today).toEqual({ opened: [12, 10, 5], closed: [11], byAgent: { Victor: { opened: [12, 10], closed: [11] } } });
    expect(d.ticketIds.periods.week.closed).toEqual([11, 3]);
    expect(d.ticketIds.periods.week.byAgent.Rafael).toEqual({ opened: [3], closed: [3] });
  });

  it('numbers_event_tickets_and_leaves_unmatched_report_rows_without_a_number', () => {
    const report: ReportSnapshot = parseReport(REPORT_CSV, REPORT_SENT);
    const r = buildBomControleData([ev('n', '2026-11-25T14:00:00Z', 92, 'created')], { closedStages: ['Feito', 'Pago', 'Fechado'], mailboxes, now: NOW, report });
    expect(r.ticketIds.open).toEqual([92]);
    expect(r.open).toBe(4);
  });
});

describe('collector with the board', () => {
  const base = { loadMailboxes: () => mailboxes, sync: async () => ({ events: [], cursor: { uidValidity: '1', lastUid: 1 } }), closedStages: ['Feito'], now: () => NOW, syncEveryMs: 60_000 };

  it('uses_the_board_and_falls_back_to_events_when_it_keeps_failing', async () => {
    let fail = false;
    const fetchLive = Object.assign(
      async (): Promise<WebTicket[]> => {
        if (fail) throw new Error('browser down');
        return [{ id: 1, agent: 'Victor', stage: 'Fazendo', openedAt: '2026-11-25T13:00:00Z', updatedAt: '2026-11-25T13:00:00Z' }];
      },
      { close: async () => undefined },
    );
    let t = NOW.getTime();
    const c = createBomControleCollector({ ...base, log: new EventLog(null), fetchLive, now: () => new Date(t), liveEveryMs: 60_000, liveStaleMs: 600_000 });
    expect((await c.collect()).liveAt).not.toBeNull();
    fail = true;
    t += 120_000; // board read fails, last good reading is still fresh enough
    expect((await c.collect()).open).toBe(1);
    t += 3_600_000; // too old: back to report/events, which know nothing here
    const late = await c.collect();
    expect(late.liveAt).toBeNull();
    expect(late.open).toBe(0);
  });
});
