import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BomControlePanel } from './BomControlePanel';
import type { BomControleData } from '../types';

afterEach(cleanup);

const data: BomControleData = {
  reportAt: '2026-11-19T03:00:21.000Z',
  open: 23,
  openedLastDay: { date: '2026-11-18', count: 4 },
  byAgent: [
    { name: 'Ana Lima', open: 9 },
    { name: 'Caio', open: 0 },
  ],
  byStage: [{ stage: 'Fazendo', count: 13 }],
  byPriority: [{ priority: 'Crítica', count: 1 }],
};

describe('BomControlePanel', () => {
  it('shows_open_count_and_tickets_opened_on_the_last_day', () => {
    render(<BomControlePanel data={data} />);
    expect(screen.getByText('Abertos').previousSibling?.textContent).toBe('23');
    expect(screen.getByText('Abertos em 18/11').previousSibling?.textContent).toBe('4');
  });

  it('says_when_the_report_was_generated_since_it_is_not_live', () => {
    render(<BomControlePanel data={data} />);
    expect(screen.getByText(/Relatório de 19\/11 às 00:00/)).toBeTruthy();
  });

  it('lists_agents_with_open_tickets_stages_and_priorities', () => {
    render(<BomControlePanel data={data} />);
    expect(screen.getByText('Ana Lima')).toBeTruthy();
    expect(screen.queryByText('Caio')).toBeNull();
    expect(screen.getByText('Fazendo')).toBeTruthy();
    expect(screen.getByText('Crítica')).toBeTruthy();
  });
});
