import { describe, expect, it } from 'vitest';
import { classifyAbandoned, type CallLogRow } from '../src/collectors/threecxAbandoned.js';

const counted = new Set(['8000']);
const ignored = new Set(['Telepol Manutenção']);
const PHONE = '11999990000';

let seq = 0;
const row = (p: Partial<CallLogRow>): CallLogRow => ({ MainCallHistoryId: `c${++seq}`, StartTime: '2026-12-11T12:00:00Z', ...p });

/** An inbound call that waited in a queue and nobody answered. */
const abandoned = (id: string, at: string, opts: { phone?: string; queue?: string; reason?: string } = {}): CallLogRow[] => [
  row({ MainCallHistoryId: id, StartTime: at, Direction: 'Inbound', CallType: 'Digital Receptionist', Answered: true, SourceCallerId: opts.phone ?? PHONE, Reason: opts.reason ?? null }),
  row({ MainCallHistoryId: id, StartTime: at, Direction: 'Inbound Queue', CallType: 'Queue', Answered: true, SourceCallerId: opts.phone ?? PHONE, DestinationDn: opts.queue ?? '8000' }),
];
const outbound = (at: string, agent: string, answered: boolean, to = PHONE): CallLogRow =>
  row({ StartTime: at, Direction: 'Outbound', CallType: 'External', Answered: answered, SourceDisplayName: agent, DestinationCallerId: to });
const answeredInbound = (id: string, at: string, agent: string, phone = PHONE): CallLogRow[] => [
  row({ MainCallHistoryId: id, StartTime: at, Direction: 'Inbound Queue', CallType: 'Queue', Answered: true, SourceCallerId: phone, DestinationDn: '8000' }),
  row({ MainCallHistoryId: id, StartTime: at, Direction: 'Inbound', CallType: 'Extension', Answered: true, SourceCallerId: phone, DestinationDisplayName: agent }),
];

describe('classifyAbandoned', () => {
  it('marks_returned_when_outbound_after_abandon_was_answered', () => {
    const out = classifyAbandoned([...abandoned('a', '2026-12-11T12:14:00Z'), outbound('2026-12-11T12:31:00Z', 'Victor (1001)', true)], counted, ignored);
    expect(out).toEqual([
      { at: '2026-12-11T12:14:00.000Z', phone: PHONE, contact: null, outcome: 'retornada', agent: 'Victor', outcomeAt: '2026-12-11T12:31:00.000Z' },
    ]);
  });

  it('marks_client_called_again_when_new_inbound_answered', () => {
    const out = classifyAbandoned([...abandoned('a', '2026-12-11T13:02:00Z'), ...answeredInbound('b', '2026-12-11T13:05:00Z', 'Thiago (1002)')], counted, ignored);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ outcome: 'clienteLigou', agent: 'Thiago', outcomeAt: '2026-12-11T13:05:00.000Z' });
  });

  it('marks_tried_when_outbound_unanswered', () => {
    const out = classifyAbandoned([...abandoned('a', '2026-12-11T13:02:00Z'), outbound('2026-12-11T13:10:00Z', 'Rildo (1003)', false)], counted, ignored);
    expect(out[0]).toMatchObject({ outcome: 'tentou', agent: 'Rildo', outcomeAt: '2026-12-11T13:10:00.000Z' });
  });

  it('prefers_returned_over_client_called_again', () => {
    const out = classifyAbandoned(
      [...abandoned('a', '2026-12-11T13:00:00Z'), ...answeredInbound('b', '2026-12-11T13:05:00Z', 'Thiago (1002)'), outbound('2026-12-11T13:20:00Z', 'Victor (1001)', true)],
      counted,
      ignored,
    );
    expect(out[0]).toMatchObject({ outcome: 'retornada', agent: 'Victor' });
  });

  it('uses_the_first_event_of_the_winning_outcome', () => {
    const out = classifyAbandoned(
      [...abandoned('a', '2026-12-11T13:00:00Z'), outbound('2026-12-11T13:40:00Z', 'Rildo (1003)', true), outbound('2026-12-11T13:20:00Z', 'Victor (1001)', true)],
      counted,
      ignored,
    );
    expect(out[0]).toMatchObject({ agent: 'Victor', outcomeAt: '2026-12-11T13:20:00.000Z' });
  });

  it('ignores_outbound_before_abandon', () => {
    const out = classifyAbandoned([outbound('2026-12-11T12:00:00Z', 'Victor (1001)', true), ...abandoned('a', '2026-12-11T12:30:00Z')], counted, ignored);
    expect(out[0]).toMatchObject({ outcome: 'semRetorno', agent: null, outcomeAt: null });
  });

  it('matches_numbers_by_last_10_digits', () => {
    const out = classifyAbandoned([...abandoned('a', '2026-12-11T12:00:00Z'), outbound('2026-12-11T12:10:00Z', 'Victor (1001)', true, '011999990000')], counted, ignored);
    expect(out[0].outcome).toBe('retornada');
  });

  it('ignores_calls_answered_by_an_extension', () => {
    expect(classifyAbandoned(answeredInbound('a', '2026-12-11T12:00:00.000Z', 'Thiago (1002)'), counted, ignored)).toEqual([]);
  });

  it('ignores_queues_not_counted', () => {
    expect(classifyAbandoned(abandoned('a', '2026-12-11T12:00:00Z', { queue: '8003' }), counted, ignored)).toEqual([]);
  });

  it('ignores_outbound_from_ignored_agent', () => {
    const out = classifyAbandoned([...abandoned('a', '2026-12-11T12:00:00Z'), outbound('2026-12-11T12:10:00Z', 'Telepol Manutenção (1099)', true)], counted, ignored);
    expect(out[0].outcome).toBe('semRetorno');
  });

  it('reads_contact_from_reason_and_null_when_only_digits', () => {
    const out = classifyAbandoned(
      [
        ...abandoned('a', '2026-12-11T12:00:00Z', { reason: `Inbound: João - Kamada San (${PHONE}) → Via trunk: 1133334444 (10000) → Ura Diurno (800)` }),
        ...abandoned('b', '2026-12-11T12:05:00Z', { phone: '2133334444', reason: 'Inbound: 2133334444 (2133334444) → Via trunk: 1133334444 (10000)' }),
      ],
      counted,
      ignored,
    );
    expect(out.map((a) => a.contact)).toEqual([null, 'João - Kamada San']);
  });

  it('each_abandon_of_same_number_is_a_row_sorted_newest_first', () => {
    const out = classifyAbandoned(
      [...abandoned('a', '2026-12-11T12:00:00Z'), ...abandoned('b', '2026-12-11T12:30:00Z'), outbound('2026-12-11T12:40:00Z', 'Victor (1001)', true)],
      counted,
      ignored,
    );
    expect(out.map((a) => [a.at, a.outcome])).toEqual([
      ['2026-12-11T12:30:00.000Z', 'retornada'],
      ['2026-12-11T12:00:00.000Z', 'retornada'],
    ]);
  });

  it('ignores_inbound_answered_by_ignored_agent', () => {
    const out = classifyAbandoned([...abandoned('a', '2026-12-11T12:00:00Z'), ...answeredInbound('b', '2026-12-11T12:10:00Z', 'Telepol Manutenção (1099)')], counted, ignored);
    expect(out[0].outcome).toBe('semRetorno');
  });

  it('normalizes_3cx_microsecond_times_to_iso_milliseconds', () => {
    const out = classifyAbandoned([...abandoned('a', '2026-12-11T12:59:49.172792Z'), outbound('2026-12-11T13:05:01.5Z', 'Victor (1001)', true)], counted, ignored);
    expect(out[0]).toMatchObject({ at: '2026-12-11T12:59:49.172Z', outcomeAt: '2026-12-11T13:05:01.500Z' });
  });
});
