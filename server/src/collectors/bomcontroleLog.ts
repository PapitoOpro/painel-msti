import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { TicketEvent } from './bomcontroleEvents.js';

export interface Cursor {
  uidValidity: string;
  lastUid: number;
}

interface Persisted {
  events: TicketEvent[];
  cursors: Record<string, Cursor>;
}

/** Event log kept on disk so a restart does not re-read every mailbox. */
export class EventLog {
  private readonly byId = new Map<string, TicketEvent>();
  private readonly cursors = new Map<string, Cursor>();

  constructor(private readonly path: string | null) {
    if (path && existsSync(path)) {
      const saved = JSON.parse(readFileSync(path, 'utf8')) as Persisted;
      for (const e of saved.events) this.byId.set(e.id, e);
      for (const [k, v] of Object.entries(saved.cursors)) this.cursors.set(k, v);
    }
  }

  events(): TicketEvent[] {
    return [...this.byId.values()];
  }

  cursor(email: string): Cursor | undefined {
    return this.cursors.get(email);
  }

  setCursor(email: string, cursor: Cursor): void {
    this.cursors.set(email, cursor);
  }

  /** Returns how many events were new. */
  add(events: TicketEvent[]): number {
    let added = 0;
    for (const e of events) {
      if (!this.byId.has(e.id)) added++;
      this.byId.set(e.id, e); // re-reading a message after a parser change replaces its old reading
    }
    return added;
  }

  save(): void {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    const data: Persisted = { events: this.events(), cursors: Object.fromEntries(this.cursors) };
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, this.path);
  }
}
