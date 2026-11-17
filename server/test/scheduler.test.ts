import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/store.js';
import { startScheduler } from '../src/scheduler.js';
import type { Collector, SourceId } from '../src/types.js';

const fixed = () => new Date('2026-11-17T12:00:00.000Z');
const ok = (id: SourceId, data: unknown): Collector<unknown> => ({ id, collect: async () => data });

describe('scheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('collector_ok_sets_status_ok_and_updatedAt', async () => {
    const store = new Store();
    const s = startScheduler([ok('wootdesk', { open: 3 })], store, 30000, fixed);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.get().wootdesk).toEqual({
      status: 'ok',
      data: { open: 3 },
      updatedAt: '2026-11-17T12:00:00.000Z',
    });
    s.stop();
  });

  it('collector_throwing_sets_down_keeps_last_data_and_other_sources_unaffected', async () => {
    const store = new Store();
    let calls = 0;
    const flaky: Collector<unknown> = {
      id: 'threecx',
      collect: async () => {
        calls++;
        if (calls === 2) throw new Error('401');
        return { activeCalls: 1 };
      },
    };
    const s = startScheduler([flaky, ok('wootdesk', { open: 1 })], store, 30000, fixed);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(30000);
    const snap = store.get();
    expect(snap.threecx.status).toBe('down');
    expect(snap.threecx.data).toEqual({ activeCalls: 1 });
    expect(snap.threecx.error).toBe('401');
    expect(snap.wootdesk.status).toBe('ok');
    s.stop();
  });

  it('collector_timeout_after_10s_sets_down', async () => {
    const store = new Store();
    const hang: Collector<unknown> = { id: 'bomcontrole', collect: () => new Promise(() => {}) };
    const s = startScheduler([hang], store, 30000, fixed);
    await vi.advanceTimersByTimeAsync(10_001);
    expect(store.get().bomcontrole.status).toBe('down');
    expect(store.get().bomcontrole.error).toMatch(/timeout/);
    s.stop();
  });

  it('subscribers_notified_on_each_change', async () => {
    const store = new Store();
    const seen: string[] = [];
    store.subscribe((snap) => seen.push(snap.wootdesk.status));
    const s = startScheduler([ok('wootdesk', { open: 1 })], store, 30000, fixed);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(30000);
    expect(seen).toEqual(['ok', 'ok']);
    s.stop();
  });
});
