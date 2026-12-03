import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BomControlePanel } from './BomControlePanel';
import type { BomControleData, BomControlePeriod } from '../types';

afterEach(cleanup);

const period = (from: string, to: string, opened: number, closed: number): BomControlePeriod => ({
  from,
  to,
  opened,
  closed,
  byAgent: [{ name: 'Ana Lima', opened, closed }],
});

const data: BomControleData = {
  lastEventAt: '2026-11-19T14:05:00.000Z',
  reportAt: '2026-11-19T03:00:21.000Z',
  liveAt: null,
  open: 23,
  periods: {
    today: period('2026-11-19', '2026-11-19', 4, 2),
    yesterday: period('2026-11-18', '2026-11-18', 7, 5),
    week: period('2026-11-13', '2026-11-19', 20, 15),
    month: period('2026-10-21', '2026-11-19', 40, 33),
  },
  byAgent: [
    { name: 'Ana Lima', open: 9 },
    { name: 'Caio', open: 0 },
  ],
  byStage: [{ stage: 'Fazendo', count: 13 }],
  agents: [
    {
      name: 'Ana Lima',
      stages: [
        { stage: 'Fazendo', count: 9 },
        { stage: 'Feito', count: 2 },
      ],
    },
    { name: 'Caio', stages: [] },
  ],
  finished: [
    { stage: 'Feito', count: 5 },
    { stage: 'Pago', count: 1 },
  ],
};

describe('BomControlePanel', () => {
  it('shows_open_now_and_the_period_counts_for_today_by_default', () => {
    render(<BomControlePanel data={data} />);
    expect(screen.getByText('Em aberto agora').previousSibling?.textContent).toBe('23');
    expect(screen.getByText('Abertos (19/11)').previousSibling?.textContent).toBe('4');
    expect(screen.getByText('Concluídos (19/11)').previousSibling?.textContent).toBe('2');
  });

  it('switches_period_without_changing_the_open_now_count', () => {
    render(<BomControlePanel data={data} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ontem' }));
    expect(screen.getByText('Abertos (18/11)').previousSibling?.textContent).toBe('7');
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    expect(screen.getByText('Abertos (13/11 a 19/11)').previousSibling?.textContent).toBe('20');
    expect(screen.getByText('Concluídos (13/11 a 19/11)').previousSibling?.textContent).toBe('15');
    expect(screen.getByText('Em aberto agora').previousSibling?.textContent).toBe('23');
    expect(screen.getByRole('button', { name: '7 dias' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('says_which_report_the_numbers_start_from_and_when_the_last_e_mail_came', () => {
    render(<BomControlePanel data={data} />);
    expect(screen.getByText(/Base: relatório de 19\/11 às 00:00/)).toBeTruthy();
    expect(screen.getByText(/Último aviso 19\/11 às 11:05/)).toBeTruthy();
  });

  it('says_when_the_numbers_were_read_straight_from_bom_controle', () => {
    render(<BomControlePanel data={{ ...data, liveAt: '2026-11-19T17:30:00.000Z' }} />);
    expect(screen.getByText(/Lido do Bom Controle às 14:30/)).toBeTruthy();
    expect(screen.queryByText(/relatório de/)).toBeNull();
  });

  it('warns_when_there_is_no_report_yet', () => {
    render(<BomControlePanel data={{ ...data, reportAt: null }} />);
    expect(screen.getByText(/Relatório diário ainda não encontrado/)).toBeTruthy();
  });

  it('shows_the_finished_total_and_a_column_for_it_in_the_table', () => {
    render(<BomControlePanel data={data} />);
    expect(screen.getByText('Finalizados').previousSibling?.textContent).toBe('6');
    expect(screen.getByRole('columnheader', { name: 'Feito' })).toBeTruthy();
  });

  it('has_one_row_per_attendant_with_period_movement_and_tickets_by_stage', () => {
    render(<BomControlePanel data={data} />);
    const ana = screen.getByRole('row', { name: /Ana Lima/ });
    // Abriu, Fechou (today), then Fazer, Fazendo, Aguard., Parado, Feito
    expect(Array.from(ana.querySelectorAll('td')).map((c) => c.textContent)).toEqual(['4', '2', '·', '9', '·', '·', '2']);
    const caio = screen.getByRole('row', { name: /Caio/ });
    expect(Array.from(caio.querySelectorAll('td')).map((c) => c.textContent)).toEqual(['0', '0', '·', '·', '·', '·', '·']);
  });

  it('period_buttons_change_the_opened_and_closed_columns', () => {
    render(<BomControlePanel data={data} />);
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    const ana = screen.getByRole('row', { name: /Ana Lima/ });
    expect(Array.from(ana.querySelectorAll('td')).slice(0, 2).map((c) => c.textContent)).toEqual(['20', '15']);
  });
});
