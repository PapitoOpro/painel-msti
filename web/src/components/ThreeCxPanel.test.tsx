import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { formatDuration, ThreeCxPanel } from './ThreeCxPanel';
import type { ThreeCxData } from '../types';

afterEach(cleanup);

const base: ThreeCxData = {
  activeCalls: 2,
  missedToday: 5,
  answeredToday: 48,
  answeredByAgent: [
    { name: 'Ana', answered: 30, talkSec: 5400 },
    { name: 'Beto', answered: 18, talkSec: 900 },
  ],
  queueWaiting: 1,
  longCallMin: 15,
  disconnected: 14,
  agents: [
    { name: 'Ana', status: 'Disponível', inCall: true, queueLoggedIn: true },
    { name: 'Beto', status: 'Ausente', inCall: false, queueLoggedIn: false },
  ],
  calls: [
    { agents: ['Beto'], seconds: 1200 },
    { agents: ['Ana'], seconds: 300 },
  ],
  abandonedToday: null,
};

describe('formatDuration', () => {
  it('formats_seconds_minutes_and_hours', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(300)).toBe('5 min');
    expect(formatDuration(3900)).toBe('1h 05');
  });
});

describe('ThreeCxPanel', () => {
  it('lists_active_calls_with_agent_and_duration_without_phone_numbers', () => {
    render(<ThreeCxPanel data={base} />);
    expect(screen.getByText('20 min')).toBeTruthy();
    expect(screen.getByText('5 min')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d{8,}/);
  });

  it('calls_over_the_threshold_are_highlighted', () => {
    render(<ThreeCxPanel data={base} />);
    const long = screen.getByText('20 min').closest('.call');
    const short = screen.getByText('5 min').closest('.call');
    expect(long?.classList.contains('call--long')).toBe(true);
    expect(short?.classList.contains('call--long')).toBe(false);
  });

  it('call_without_a_known_agent_says_so', () => {
    render(<ThreeCxPanel data={{ ...base, calls: [{ agents: [], seconds: 30 }] }} />);
    expect(screen.getByText(/Agente não identificado/i)).toBeTruthy();
  });

  it('agents_show_portuguese_status_in_call_tag_and_out_of_queue_tag', () => {
    render(<ThreeCxPanel data={base} />);
    expect(screen.getByText('Disponível')).toBeTruthy();
    expect(screen.getByText('Ausente')).toBeTruthy();
    expect(screen.getAllByText(/em ligação/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/fora da fila/i)).toBeTruthy(); // only Beto: logged out of the queue
  });

  it('shows_missed_today_as_dash_when_report_is_unavailable', () => {
    render(<ThreeCxPanel data={{ ...base, missedToday: null }} />);
    expect(screen.getByText('Perdidas hoje').previousSibling?.textContent).toBe('—');
  });

  it('shows_disconnected_extensions_count_only_when_positive', () => {
    const { rerender } = render(<ThreeCxPanel data={base} />);
    expect(screen.getByText(/14 ramais sem telefone conectado/i)).toBeTruthy();
    rerender(<ThreeCxPanel data={{ ...base, disconnected: 0 }} />);
    expect(screen.queryByText(/sem telefone conectado/i)).toBeNull();
  });

  it('no_calls_message_when_idle', () => {
    render(<ThreeCxPanel data={{ ...base, calls: [], activeCalls: 0 }} />);
    expect(screen.getByText(/Nenhuma chamada em andamento/i)).toBeTruthy();
  });

  it('shows_answered_today_and_each_agents_answered_calls_with_talk_time', () => {
    render(<ThreeCxPanel data={base} />);
    expect(screen.getByText('Atendidas hoje').previousSibling?.textContent).toBe('48');
    const ana = screen.getByText('Ana', { selector: '.answered__name' }).closest('li');
    expect(ana?.textContent).toContain('30');
    expect(ana?.textContent).toContain('1h 30');
  });

  it('answered_shows_dash_and_hides_the_list_when_report_is_unavailable', () => {
    render(<ThreeCxPanel data={{ ...base, answeredToday: null, answeredByAgent: [] }} />);
    expect(screen.getByText('Atendidas hoje').previousSibling?.textContent).toBe('—');
    expect(screen.queryByText(/Atendidas por agente/i)).toBeNull();
  });
});

describe('ThreeCxPanel abandoned list', () => {
  const abandonedToday: ThreeCxData['abandonedToday'] = [
    { at: '2026-12-11T13:40:00Z', phone: '11900000003', contact: null, outcome: 'semRetorno', agent: null, outcomeAt: null },
    { at: '2026-12-11T12:14:00Z', phone: '11900000001', contact: 'Kamada San', outcome: 'retornada', agent: 'Victor', outcomeAt: '2026-12-11T12:31:00Z' },
  ];

  it('missed_is_not_clickable_when_call_log_unavailable', () => {
    render(<ThreeCxPanel data={base} />);
    expect(screen.queryByRole('button', { name: /Perdidas hoje/ })).toBeNull();
  });

  it('clicking_missed_lists_abandoned_with_outcome', () => {
    render(<ThreeCxPanel data={{ ...base, abandonedToday }} />);
    expect(screen.queryByText('Sem retorno')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Perdidas hoje/ }));
    expect(screen.getByText('Retornada por Victor às 09:31')).toBeTruthy();
    expect(screen.getByText('Sem retorno')).toBeTruthy();
    expect(screen.getByText(/Kamada San/)).toBeTruthy();
    expect(screen.getByText(/11900000003/)).toBeTruthy();
    expect(screen.getByText('10:40')).toBeTruthy();
  });

  it('shows_other_outcome_texts', () => {
    render(
      <ThreeCxPanel
        data={{
          ...base,
          abandonedToday: [
            { at: '2026-12-11T13:00:00Z', phone: '1', contact: null, outcome: 'clienteLigou', agent: 'Thiago', outcomeAt: '2026-12-11T13:05:00Z' },
            { at: '2026-12-11T12:00:00Z', phone: '2', contact: null, outcome: 'tentou', agent: 'Rildo', outcomeAt: '2026-12-11T12:10:00Z' },
          ],
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Perdidas hoje/ }));
    expect(screen.getByText('Cliente ligou de novo · Thiago 10:05')).toBeTruthy();
    expect(screen.getByText('Tentou retornar (Rildo às 09:10)')).toBeTruthy();
  });

  it('clicking_missed_again_hides_the_list', () => {
    render(<ThreeCxPanel data={{ ...base, abandonedToday }} />);
    const missed = screen.getByRole('button', { name: /Perdidas hoje/ });
    fireEvent.click(missed);
    expect(missed.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Sem retorno')).toBeTruthy();
    fireEvent.click(missed);
    expect(screen.queryByText('Sem retorno')).toBeNull();
  });

  it('missed_is_the_only_control_for_the_list', () => {
    render(<ThreeCxPanel data={{ ...base, abandonedToday }} />);
    expect(screen.queryByRole('button', { name: /abandonadas/ })).toBeNull();
  });

  it('shows_empty_message_when_no_abandoned', () => {
    render(<ThreeCxPanel data={{ ...base, abandonedToday: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: /Perdidas hoje/ }));
    expect(screen.getByText('Nenhuma abandonada hoje.')).toBeTruthy();
  });
});
