import type { Snapshot, SourceId } from './types.js';

const empty = <T>() => ({ status: 'down' as const, data: null as T | null, updatedAt: null });

export class Store {
  private snapshot: Snapshot = {
    wootdesk: empty(),
    bomcontrole: empty(),
    threecx: empty(),
  };
  private listeners = new Set<(s: Snapshot) => void>();

  constructor(opts: { disabled?: SourceId[] } = {}) {
    for (const id of opts.disabled ?? []) {
      this.snapshot = { ...this.snapshot, [id]: { status: 'disabled', data: null, updatedAt: null } };
    }
  }

  get(): Snapshot {
    return this.snapshot;
  }

  set<K extends SourceId>(id: K, state: Snapshot[K]): void {
    this.snapshot = { ...this.snapshot, [id]: state };
    for (const fn of this.listeners) fn(this.snapshot);
  }

  subscribe(fn: (s: Snapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
