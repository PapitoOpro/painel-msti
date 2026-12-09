import { describe, expect, it } from 'vitest';
import type { PrazoTicket } from '../src/desempenho/prazoCsv.js';
import { evaluatePrazo, isProject, limitMinutes, type PrazoRules } from '../src/desempenho/prazo.js';

const sp = (iso: string): string => new Date(`${iso}-03:00`).toISOString();
const rules: PrazoRules = { holidays: [], projectTypes: ['Instalação', 'Atualização', 'Acompanhamento inicial'] };
const NOW = new Date(`2026-12-09T15:00:00-03:00`); // Wednesday

function t(over: Partial<PrazoTicket>): PrazoTicket {
  return {
    id: 1,
    agent: 'Victor',
    priority: 'Normal',
    type: 'Suporte PDV',
    stage: 'Fechado',
    openedAt: sp('2026-12-01T09:00:00'),
    lastInteractionAt: sp('2026-12-01T10:00:00'),
    concludedAt: sp('2026-12-03T06:00:00'),
    deleted: false,
    reopened: false,
    ...over,
  };
}

describe('prazo', () => {
  it('normal_within_540_business_minutes_is_ok', () => {
    const r = evaluatePrazo(
      [t({ id: 1, lastInteractionAt: sp('2026-12-01T18:00:00') }), t({ id: 2, lastInteractionAt: sp('2026-12-02T09:01:00') })],
      [],
      'Victor',
      NOW,
      rules,
    );
    expect(r).toMatchObject({ ok: 1, total: 2, concluded: 2 });
  });

  it('critica_uses_1620', () => {
    expect(limitMinutes('Critica')).toBe(1620);
    expect(limitMinutes('Crítica')).toBe(1620);
    expect(limitMinutes('Alta')).toBe(1620);
    expect(limitMinutes('Normal')).toBe(540);
    const r = evaluatePrazo([t({ priority: 'Critica', lastInteractionAt: sp('2026-12-03T18:00:00') })], [], 'Victor', NOW, rules);
    expect(r.ok).toBe(1);
  });

  it('unknown_priority_uses_normal_limit', () => {
    expect(limitMinutes('Baixa')).toBe(540);
    expect(limitMinutes('')).toBe(540);
  });

  it('project_types_are_excluded_accent_insensitive', () => {
    expect(isProject('Instalação do Sistema TOTVS CHEF', rules.projectTypes)).toBe(true);
    expect(isProject('ATUALIZACAO TOTVS CHEF', rules.projectTypes)).toBe(true);
    expect(isProject('Instala��o do Sistema', rules.projectTypes)).toBe(false);
    expect(isProject('Suporte PDV', rules.projectTypes)).toBe(false);
    const r = evaluatePrazo([t({ type: 'Instalação do Sistema TOTVS CHEF', lastInteractionAt: sp('2026-12-08T10:00:00') })], [], 'Victor', NOW, rules);
    expect(r.total).toBe(0);
  });

  it('deleted_and_other_agents_are_excluded', () => {
    const r = evaluatePrazo([t({ deleted: true }), t({ agent: 'Rildo' })], [], 'Victor', NOW, rules);
    expect(r).toMatchObject({ ok: 0, total: 0, concluded: 0 });
  });

  it('open_past_limit_counts_as_late_and_goes_to_toFinish', () => {
    const r = evaluatePrazo(
      [t({ id: 7, concludedAt: undefined, stage: 'Fazendo', openedAt: sp('2026-12-08T09:00:00') })],
      [],
      'Victor',
      NOW,
      rules,
    );
    expect(r).toMatchObject({ ok: 0, total: 1, concluded: 0 });
    // Deadline 08/12 18:00; now 09/12 15:00 = 360 business minutes late.
    expect(r.toFinish).toEqual([{ id: 7, priority: 'Normal', overdueMin: 360, dueToday: false }]);
  });

  it('open_within_limit_is_pending_and_listed_when_due_today', () => {
    const r = evaluatePrazo(
      [
        t({ id: 8, concludedAt: undefined, openedAt: sp('2026-12-09T09:00:00') }),
        t({ id: 9, concludedAt: undefined, openedAt: sp('2026-12-09T14:00:00') }),
      ],
      [],
      'Victor',
      NOW,
      rules,
    );
    expect(r).toMatchObject({ ok: 0, total: 0 });
    expect(r.toFinish).toEqual([{ id: 8, priority: 'Normal', overdueMin: 0, dueToday: true }]);
  });

  it('carry_over_only_feeds_toFinish', () => {
    const r = evaluatePrazo([], [t({ id: 3, concludedAt: undefined, openedAt: sp('2026-11-28T09:00:00') })], 'Victor', NOW, rules);
    expect(r).toMatchObject({ ok: 0, total: 0, concluded: 0 });
    expect(r.toFinish.map((x) => x.id)).toEqual([3]);
  });

  it('to_finish_lists_most_overdue_first', () => {
    const r = evaluatePrazo(
      [
        t({ id: 10, concludedAt: undefined, openedAt: sp('2026-12-08T09:00:00') }),
        t({ id: 11, concludedAt: undefined, openedAt: sp('2026-12-04T09:00:00') }),
      ],
      [],
      'Victor',
      NOW,
      rules,
    );
    expect(r.toFinish.map((x) => x.id)).toEqual([11, 10]);
  });

  it('ticket_with_an_invalid_date_is_ignored_not_fatal', () => {
    const r = evaluatePrazo([t({ id: 30, concludedAt: undefined, openedAt: 'not a date' })], [], 'Victor', NOW, rules);
    expect(r).toMatchObject({ ok: 0, total: 0, toFinish: [] });
  });
});
