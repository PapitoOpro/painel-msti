import { cleanup, render, screen } from '@testing-library/react';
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
