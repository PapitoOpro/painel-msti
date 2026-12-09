import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PrazoTicket } from '../src/desempenho/prazoCsv.js';
import { PrazoStore } from '../src/desempenho/prazoStore.js';

const sp = (iso: string): Date => new Date(`${iso}-03:00`);
const file = (): string => join(mkdtempSync(join(tmpdir(), 'prazo-')), 'desempenho-chamados.json');

function t(id: number, concluded: boolean, opened = '2026-11-20T10:00:00'): PrazoTicket {
  return {
    id,
    agent: 'Victor',
    priority: 'Normal',
    type: 'Suporte PDV',
    stage: concluded ? 'Fechado' : 'Fazendo',
    openedAt: sp(opened).toISOString(),
    lastInteractionAt: sp(opened).toISOString(),
    ...(concluded ? { concludedAt: sp('2026-11-25T06:00:00').toISOString() } : {}),
    deleted: false,
    reopened: false,
  };
}

describe('PrazoStore', () => {
  it('new_month_moves_unconcluded_previous_tickets_to_carry_over', () => {
    const s = new PrazoStore(file());
    s.update([t(1, true), t(2, false)], sp('2026-11-30T07:00:00'));
    s.update([t(3, false, '2026-12-01T09:00:00')], sp('2026-12-01T07:00:00'));
    const g = s.get(sp('2026-12-01T10:00:00'));
    expect(g.month).toBe('2026-12');
    expect(g.tickets.map((x) => x.id)).toEqual([3]);
    expect(g.carryOver.map((x) => x.id)).toEqual([2]);
  });

  it('before_the_first_csv_of_the_month_previous_tickets_are_carry_over', () => {
    const s = new PrazoStore(file());
    s.update([t(1, true), t(2, false)], sp('2026-11-30T07:00:00'));
    const g = s.get(sp('2026-12-01T05:00:00'));
    expect(g.month).toBe('2026-12');
    expect(g.tickets).toEqual([]);
    expect(g.carryOver.map((x) => x.id)).toEqual([2]);
  });

  it('older_csv_does_not_replace_newer_month', () => {
    const s = new PrazoStore(file());
    s.update([t(3, false, '2026-12-01T09:00:00')], sp('2026-12-01T07:00:00'));
    s.update([t(2, false)], sp('2026-11-30T07:00:00'));
    expect(s.get(sp('2026-12-01T10:00:00')).tickets.map((x) => x.id)).toEqual([3]);
  });

  it('carry_over_expires_60_days_after_opening', () => {
    const s = new PrazoStore(file());
    s.update([t(20, false, '2026-10-01T10:00:00'), t(21, false, '2026-10-20T10:00:00')], sp('2026-10-31T07:00:00'));
    s.update([], sp('2026-11-01T07:00:00'));
    s.update([], sp('2026-12-01T07:00:00'));
    expect(s.get(sp('2026-12-05T10:00:00')).carryOver.map((x) => x.id)).toEqual([21]);
  });

  it('apply_board_drops_carry_over_not_open', () => {
    const s = new PrazoStore(file());
    s.update([t(2, false), t(4, false)], sp('2026-11-30T07:00:00'));
    s.update([], sp('2026-12-01T07:00:00'));
    s.applyBoard(new Set([4, 99]));
    expect(s.get(sp('2026-12-01T10:00:00')).carryOver.map((x) => x.id)).toEqual([4]);
  });

  it('persists_and_reloads_without_free_text', () => {
    const f = file();
    const s = new PrazoStore(f);
    s.update([t(5, false, '2026-12-02T09:00:00')], sp('2026-12-02T07:00:00'));
    const again = new PrazoStore(f);
    const g = again.get(sp('2026-12-02T10:00:00'));
    expect(g.tickets.map((x) => x.id)).toEqual([5]);
    expect(g.receivedAt).toBe(sp('2026-12-02T07:00:00').toISOString());
    expect(Object.keys(JSON.parse(readFileSync(f, 'utf8')).tickets[0]).sort()).toEqual(
      ['agent', 'deleted', 'id', 'lastInteractionAt', 'openedAt', 'priority', 'reopened', 'stage', 'type'].sort(),
    );
  });

  it('corrupt_file_starts_empty', () => {
    const f = file();
    writeFileSync(f, '{not json');
    expect(new PrazoStore(f).get(sp('2026-12-02T10:00:00')).tickets).toEqual([]);
  });
});
