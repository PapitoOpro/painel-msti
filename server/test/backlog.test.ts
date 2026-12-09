import { describe, expect, it } from 'vitest';
import type { WebTicket } from '../src/collectors/bomcontroleWeb.js';
import { countBacklog } from '../src/desempenho/backlog.js';

const NOW = new Date('2026-12-09T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const closed = ['Feito', 'Fechado'];

function t(id: number, stage: string, openedAt: string): WebTicket {
  return { id, agent: 'Victor', stage, openedAt, updatedAt: openedAt };
}
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();

describe('countBacklog', () => {
  it('counts_open_tickets_older_than_7_days', () => {
    const tickets = [
      t(1, 'Em andamento', ago(8 * DAY)),
      t(2, 'Em andamento', ago(6 * DAY)),
      t(3, 'Em andamento', ago(7 * DAY)),
    ];
    expect(countBacklog(tickets, new Set(), closed, NOW)).toBe(1);
  });

  it('closed_stages_do_not_count', () => {
    const tickets = [t(1, 'Feito', ago(10 * DAY)), t(2, 'fechado', ago(10 * DAY)), t(3, 'Aberto', ago(10 * DAY))];
    expect(countBacklog(tickets, new Set(), closed, NOW)).toBe(1);
  });

  it('known_projects_do_not_count', () => {
    const tickets = [t(1, 'Aberto', ago(10 * DAY)), t(2, 'Aberto', ago(10 * DAY))];
    expect(countBacklog(tickets, new Set([1]), closed, NOW)).toBe(1);
  });

  it('invalid_date_is_ignored', () => {
    expect(countBacklog([t(1, 'Aberto', 'lixo')], new Set(), closed, NOW)).toBe(0);
  });
});
