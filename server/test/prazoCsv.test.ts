import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPrazoReport, parsePrazoCsv } from '../src/desempenho/prazoCsv.js';

const csv = readFileSync(join(import.meta.dirname, 'fixtures', 'prazo_resolucao.csv'), 'utf8');

describe('prazoCsv', () => {
  it('parses_all_tickets_including_multiline_free_text', () => {
    const r = parsePrazoCsv(csv);
    expect(r.tickets.map((t) => t.id)).toEqual([5001, 5002, 5003, 5004]);
    expect(r.skipped).toBe(0);
    expect(r.tickets[1]).toMatchObject({ agent: 'Gabriela Rocha', priority: 'Normal', type: 'Suporte Chef Web', stage: 'Feito' });
  });

  it('reads_tail_fields_from_the_end', () => {
    const t = parsePrazoCsv(csv).tickets[2]!;
    expect(t.concludedAt).toBeUndefined();
    expect(t).toMatchObject({ id: 5003, agent: 'Rildo', stage: 'Fazendo', priority: 'Critica', type: 'Arquivos Fiscais', deleted: false, reopened: false });
    expect(parsePrazoCsv(csv).tickets[3]!.deleted).toBe(true);
  });

  it('converts_sao_paulo_time_to_utc', () => {
    const t = parsePrazoCsv(csv).tickets[2]!;
    expect(t.openedAt).toBe('2026-12-03T11:47:04.000Z');
    expect(t.lastInteractionAt).toBe('2026-12-03T14:00:00.000Z');
    expect(parsePrazoCsv(csv).tickets[0]!.concludedAt).toBe('2026-12-03T09:00:19.000Z');
  });

  it('does_not_keep_free_text', () => {
    const out = JSON.stringify(parsePrazoCsv(csv));
    for (const text of ['IMPRESSORA', 'linha um', 'resposta', 'Padaria', 'Mercado', '#999']) expect(out).not.toContain(text);
  });

  it('broken_record_is_skipped_not_invented', () => {
    const r = parsePrazoCsv(`${csv}5005;SEM FIM;texto cortado no meio\r\n`);
    expect(r.tickets).toHaveLength(4);
    expect(r.skipped).toBe(1);
  });

  it('broken_middle_record_is_skipped_never_given_to_someone_else', () => {
    const r = parsePrazoCsv(csv.replace('Padaria Exemplo Ltda', 'Padaria; Exemplo Ltda'));
    expect(r.tickets.find((t) => t.id === 5001)).toBeUndefined();
    expect(r.tickets.map((t) => t.id)).toEqual([5003, 5004]);
    expect(r.skipped).toBe(1);
  });

  it('is_prazo_report_accepts_bom_header_and_rejects_agent_report', () => {
    expect(isPrazoReport(csv)).toBe(true);
    expect(isPrazoReport(csv.replace(/^﻿/, ''))).toBe(true);
    expect(isPrazoReport('Tickets por agente - ServiceDesk BomControle;;;')).toBe(false);
  });
});
