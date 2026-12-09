import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ReopenTracker } from '../src/desempenho/reopens.js';

const file = (): string => join(mkdtempSync(join(tmpdir(), 'reopen-')), 'desempenho-reaberturas.json');
const at = (iso: string): Date => new Date(`${iso}-03:00`);

describe('ReopenTracker', () => {
  it('closed_then_open_is_one_reopen_for_who_closed_it', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 1, agent: 'Victor', closed: false }], at('2026-12-01T09:00:00'));
    r.observe([{ id: 1, agent: 'Victor', closed: true }], at('2026-12-01T10:00:00'));
    r.observe([{ id: 1, agent: 'Rildo', closed: false }], at('2026-12-02T10:00:00'));
    expect(r.count('Victor', '2026-12')).toBe(1);
    expect(r.count('Rildo', '2026-12')).toBe(0);
  });

  it('observation_older_than_the_last_change_is_ignored', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 10, agent: 'Victor', closed: false }], at('2026-12-01T09:00:00'));
    r.observe([{ id: 10, agent: 'Victor', closed: true }], at('2026-12-01T11:00:00')); // board
    r.observe([{ id: 10, agent: 'Victor', closed: false }], at('2026-12-01T10:00:00')); // report generated earlier
    expect(r.count('Victor', '2026-12')).toBe(0);
  });

  it('first_sighting_is_never_a_reopen', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 2, agent: 'Victor', closed: false }], at('2026-12-01T09:00:00'));
    expect(r.count('Victor', '2026-12')).toBe(0);
  });

  it('feito_to_fechado_is_not_a_reopen', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 3, agent: 'Victor', closed: true }], at('2026-12-01T09:00:00'));
    r.observe([{ id: 3, agent: 'Victor', closed: true }], at('2026-12-03T06:00:00'));
    expect(r.count('Victor', '2026-12')).toBe(0);
  });

  it('same_reopen_not_counted_twice_on_repeated_polls', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 4, agent: 'Victor', closed: true }], at('2026-12-01T09:00:00'));
    r.observe([{ id: 4, agent: 'Victor', closed: false }], at('2026-12-01T10:00:00'));
    r.observe([{ id: 4, agent: 'Victor', closed: false }], at('2026-12-01T10:01:00'));
    expect(r.count('Victor', '2026-12')).toBe(1);
  });

  it('missing_id_in_a_poll_changes_nothing', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 5, agent: 'Victor', closed: true }], at('2026-12-01T09:00:00'));
    r.observe([], at('2026-12-01T10:00:00'));
    r.observe([{ id: 5, agent: 'Victor', closed: true }], at('2026-12-01T11:00:00'));
    expect(r.count('Victor', '2026-12')).toBe(0);
  });

  it('count_filters_by_month_of_reopen', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 6, agent: 'Victor', closed: true }], at('2026-11-29T09:00:00'));
    r.observe([{ id: 6, agent: 'Victor', closed: false }], at('2026-12-01T09:00:00'));
    expect(r.count('Victor', '2026-11')).toBe(0);
    expect(r.count('Victor', '2026-12')).toBe(1);
  });

  it('persists_across_restarts', () => {
    const f = file();
    new ReopenTracker(f).observe([{ id: 7, agent: 'Victor', closed: true }], at('2026-12-01T09:00:00'));
    const r = new ReopenTracker(f);
    r.observe([{ id: 7, agent: 'Victor', closed: false }], at('2026-12-01T10:00:00'));
    expect(r.count('Victor', '2026-12')).toBe(1);
  });

  it('prunes_state_older_than_90_days', () => {
    const r = new ReopenTracker(file());
    r.observe([{ id: 8, agent: 'Victor', closed: true }], at('2026-08-01T09:00:00'));
    r.observe([{ id: 9, agent: 'Victor', closed: true }], at('2026-12-01T09:00:00'));
    // 8 was forgotten: seeing it open again is a first sighting, not a reopen.
    r.observe([{ id: 8, agent: 'Victor', closed: false }], at('2026-12-02T09:00:00'));
    expect(r.count('Victor', '2026-12')).toBe(0);
  });
});
