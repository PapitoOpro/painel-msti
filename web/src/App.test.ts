import { describe, expect, it } from 'vitest';
import { lastUpdate } from './App';
import type { Snapshot } from './types';

const src = (updatedAt: string | null) => ({ status: 'ok' as const, data: null, updatedAt });

describe('lastUpdate', () => {
  it('is_null_before_the_first_reading', () => {
    expect(lastUpdate(null)).toBeNull();
    expect(lastUpdate({ wootdesk: src(null), bomcontrole: src(null), threecx: src(null) } as Snapshot)).toBeNull();
  });

  it('is_the_newest_source_reading', () => {
    const snap = { wootdesk: src('2026-12-11T10:00:00Z'), bomcontrole: src('2026-12-11T10:05:00Z'), threecx: src(null) } as Snapshot;
    expect(lastUpdate(snap)).toBe(Date.parse('2026-12-11T10:05:00Z'));
  });
});
