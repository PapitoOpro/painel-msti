import { describe, expect, it } from 'vitest';
import { createBomControleCollector, parseTicketsCsv } from '../src/collectors/bomcontrole.js';

// Synthetic report in the real layout (latin1 text, ';' separated, one block per agent).
const H = 'Abertura;;;Título;Cliente;;Prioridade;Etapa atual;;Conclusão;;Prioridade;Tipo Ocorrência';
const csv = [
  'Tickets por agente - ServiceDesk BomControle;;;;;;;;;;;;',
  'Agente;;Ana Lima;;;;;;;;;;',
  H,
  '03/11/2026 13:42:02;;;Titulo A;Cliente X;;Normal;;Fechado;;06/11/2026 06:00:20;Normal;Suporte PDV',
  '17/11/2026 09:00:00;;;Titulo B;Cliente Y;;Alta;;Fazendo;;;Alta;Suporte PDV',
  '18/11/2026 10:00:00;;;Titulo C;Cliente Z;;Normal;;Fazer;;;Normal;',
  'Agente;;Beto Souza;;;;;;;;;;',
  H,
  '18/11/2026 11:30:00;;;Titulo D;Cliente W;;Critica;;Aguardando Resp Cliente;;;Critica;Suporte PDV',
  '18/11/2026 15:00:00;;;Titulo E;Cliente V;;Normal;;Fechado;;18/11/2026 16:00:00;Normal;Suporte PDV',
  'Agente;;Caio Sem Tickets;;;;;;;;;;',
  H,
].join('\r\n');

// Report e-mailed at 00:00 America/Sao_Paulo on 19/11 (03:00 UTC): "last day" is 18/11.
const sentAt = new Date('2026-11-19T03:00:21Z');

describe('parseTicketsCsv', () => {
  const d = parseTicketsCsv(csv, sentAt);

  it('counts_open_as_everything_not_closed', () => {
    expect(d.open).toBe(3);
  });

  it('counts_tickets_opened_on_the_last_day_of_the_report', () => {
    expect(d.openedLastDay).toEqual({ date: '2026-11-18', count: 3 });
  });

  it('midday_report_counts_tickets_opened_today_so_far', () => {
    const midday = parseTicketsCsv(csv, new Date('2026-11-18T14:00:05Z')); // 11:00 in São Paulo
    expect(midday.openedLastDay).toEqual({ date: '2026-11-18', count: 3 });
    const evening = parseTicketsCsv(csv, new Date('2026-11-20T20:00:05Z')); // 17:00 on 20/11
    expect(evening.openedLastDay).toEqual({ date: '2026-11-20', count: 0 });
  });

  it('groups_open_tickets_by_agent_biggest_first_keeping_agents_with_zero', () => {
    expect(d.byAgent).toEqual([
      { name: 'Ana Lima', open: 2 },
      { name: 'Beto Souza', open: 1 },
      { name: 'Caio Sem Tickets', open: 0 },
    ]);
  });

  it('groups_open_tickets_by_stage_and_priority_with_accented_label', () => {
    expect(d.byStage).toEqual([
      { stage: 'Aguardando Resp Cliente', count: 1 },
      { stage: 'Fazendo', count: 1 },
      { stage: 'Fazer', count: 1 },
    ]);
    expect(d.byPriority).toEqual([
      { priority: 'Crítica', count: 1 },
      { priority: 'Alta', count: 1 },
      { priority: 'Normal', count: 1 },
    ]);
  });

  it('never_exposes_client_names_or_titles', () => {
    const json = JSON.stringify(d);
    expect(json).not.toMatch(/Cliente [XYZWV]|Titulo/);
  });

  it('records_when_the_report_was_sent', () => {
    expect(d.reportAt).toBe('2026-11-19T03:00:21.000Z');
  });

  it('rejects_a_file_that_is_not_the_expected_report', () => {
    expect(() => parseTicketsCsv('a;b;c\r\n1;2;3', sentAt)).toThrow(/unexpected report/);
  });
});

describe('createBomControleCollector', () => {
  it('parses_the_latest_report_from_the_mailbox', async () => {
    const c = createBomControleCollector(async () => ({ receivedAt: sentAt, csv }));
    expect((await c.collect()).open).toBe(3);
    expect(c.id).toBe('bomcontrole');
  });

  it('fails_clearly_when_no_report_has_arrived_yet', async () => {
    const c = createBomControleCollector(async () => null);
    await expect(c.collect()).rejects.toThrow(/no report/);
  });
});
