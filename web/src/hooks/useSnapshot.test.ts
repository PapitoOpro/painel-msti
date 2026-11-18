import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isStale, useSnapshot, type EventSourceLike } from './useSnapshot';

class FakeES implements EventSourceLike {
  static instances: FakeES[] = [];
  listeners: Record<string, ((e: { data: string }) => void)[]> = {};
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeES.instances.push(this);
  }
  addEventListener(type: string, fn: (e: { data: string }) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  close(): void {
    this.closed = true;
  }
  emit(type: string, data: unknown): void {
    for (const fn of this.listeners[type] ?? []) fn({ data: JSON.stringify(data) });
  }
}

const down = { status: 'down', data: null, updatedAt: null };
const snap = (updatedAt: string | null) => ({
  wootdesk: { status: 'ok', data: {}, updatedAt },
  bomcontrole: down,
  threecx: down,
});

describe('useSnapshot', () => {
  beforeEach(() => {
    FakeES.instances = [];
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200 })));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('stale_true_when_updatedAt_older_than_90s', () => {
    const now = Date.parse('2026-11-17T12:02:00Z');
    expect(isStale(snap('2026-11-17T12:00:00Z') as never, now)).toBe(true);
    expect(isStale(snap('2026-11-17T12:01:00Z') as never, now)).toBe(false);
    expect(isStale(null, now)).toBe(true);
  });

  it('reconnects_after_stream_error', async () => {
    renderHook(() => useSnapshot((url) => new FakeES(url)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(FakeES.instances).toHaveLength(1);
    act(() => FakeES.instances[0]!.onerror?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(FakeES.instances).toHaveLength(2);
    expect(FakeES.instances[0]!.closed).toBe(true);
  });

  it('exposes_snapshot_from_stream_events', async () => {
    const { result } = renderHook(() => useSnapshot((url) => new FakeES(url)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => FakeES.instances[0]!.emit('snapshot', snap('2026-11-17T12:00:00Z')));
    expect(result.current.snapshot?.wootdesk.status).toBe('ok');
  });

  it('stream_error_with_expired_session_shows_login_and_stops_retrying', async () => {
    const f = vi.fn().mockResolvedValueOnce({ status: 200 }).mockResolvedValue({ status: 401 });
    vi.stubGlobal('fetch', f);
    const { result } = renderHook(() => useSnapshot((url) => new FakeES(url)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => FakeES.instances[0]!.onerror?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(result.current.authRequired).toBe(true);
    expect(FakeES.instances).toHaveLength(1);
  });
});
