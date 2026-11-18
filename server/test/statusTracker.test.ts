import { describe, expect, it } from 'vitest';
import { StatusTracker } from '../src/statusTracker.js';

const t = (s: string): Date => new Date(`2026-11-20T${s}-03:00`);

describe('StatusTracker', () => {
  it('first_update_emits_no_events', () => {
    const tr = new StatusTracker();
    tr.update([{ name: 'Ana', status: 'online' }], t('10:00:00'));
    expect(tr.recent()).toEqual([]);
  });

  it('change_emits_event_with_from_and_to', () => {
    const tr = new StatusTracker();
    tr.update([{ name: 'Ana', status: 'online' }], t('10:00:00'));
    tr.update([{ name: 'Ana', status: 'offline' }], t('10:01:00'));
    expect(tr.recent()).toEqual([{ name: 'Ana', from: 'online', to: 'offline', ts: t('10:01:00').toISOString() }]);
  });

  it('unchanged_status_emits_nothing_and_new_agent_is_not_a_change', () => {
    const tr = new StatusTracker();
    tr.update([{ name: 'Ana', status: 'online' }], t('10:00:00'));
    tr.update([{ name: 'Ana', status: 'online' }, { name: 'Beto', status: 'busy' }], t('10:01:00'));
    expect(tr.recent()).toEqual([]);
  });

  it('keeps_last_200_events_newest_first', () => {
    const tr = new StatusTracker();
    tr.update([{ name: 'Ana', status: 'online' }], t('10:00:00'));
    for (let i = 0; i < 250; i++) {
      tr.update([{ name: 'Ana', status: i % 2 === 0 ? 'offline' : 'online' }], new Date(t('10:00:00').getTime() + (i + 1) * 1000));
    }
    const ev = tr.recent();
    expect(ev).toHaveLength(200);
    expect(ev[0]!.ts > ev[199]!.ts).toBe(true);
  });
});
