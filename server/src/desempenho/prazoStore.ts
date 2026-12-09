import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { logger } from '../logger.js';
import type { PrazoTicket } from './prazoCsv.js';
import { spMonth } from './prazo.js';

interface State {
  month: string | null;
  receivedAt: string | null;
  tickets: PrazoTicket[];
  carryOver: PrazoTicket[];
}

const empty = (): State => ({ month: null, receivedAt: null, tickets: [], carryOver: [] });
const unfinished = (t: PrazoTicket): boolean => !t.concludedAt && !t.deleted;
/** Without a board reading to close them, carry-over tickets would stay forever: they expire this long after opening. */
const CARRY_MAX_MS = 60 * 86_400_000;

/**
 * Latest "prazo de resolucao" CSV (current month only, it resets on the 1st) plus the tickets of earlier months
 * still open, kept until the board shows them closed. Only the parsed fields are stored, never free text.
 */
export class PrazoStore {
  private state: State;

  constructor(private readonly file: string) {
    this.state = this.load();
  }

  update(tickets: PrazoTicket[], receivedAt: Date): void {
    const month = spMonth(receivedAt);
    const { month: current } = this.state;
    if (current && month < current) return; // a late report of an earlier month
    if (current && month > current) this.state.carryOver = this.rollOver(month);
    const ids = new Set(tickets.map((t) => t.id));
    this.state = {
      month,
      receivedAt: receivedAt.toISOString(),
      tickets,
      carryOver: this.state.carryOver.filter((t) => !ids.has(t.id)),
    };
    this.save();
  }

  /** Keeps only the carry-over tickets the board still shows open. */
  applyBoard(openIds: Set<number>): void {
    const before = this.state.carryOver.length;
    this.state.carryOver = this.state.carryOver.filter((t) => openIds.has(t.id));
    if (this.state.carryOver.length !== before) this.save();
  }

  /** The month of `now`: before its first report arrives, last month's open tickets are carry-over. */
  get(now: Date): { month: string; receivedAt: string | null; tickets: PrazoTicket[]; carryOver: PrazoTicket[] } {
    const month = spMonth(now);
    const { month: current, receivedAt, tickets, carryOver } = this.state;
    const fresh = (list: PrazoTicket[]): PrazoTicket[] => list.filter((t) => now.getTime() - Date.parse(t.openedAt) <= CARRY_MAX_MS);
    if (current === month) return { month, receivedAt, tickets, carryOver: fresh(carryOver) };
    return { month, receivedAt, tickets: [], carryOver: fresh(current && current < month ? this.rollOver(month) : carryOver) };
  }

  private rollOver(month: string): PrazoTicket[] {
    const byId = new Map<number, PrazoTicket>();
    for (const t of [...this.state.carryOver, ...this.state.tickets]) if (unfinished(t) && spMonth(new Date(t.openedAt)) < month) byId.set(t.id, t);
    return [...byId.values()];
  }

  private load(): State {
    if (!existsSync(this.file)) return empty();
    try {
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as State;
      return Array.isArray(s.tickets) && Array.isArray(s.carryOver) ? s : empty();
    } catch (err) {
      logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'desempenho: unreadable tickets file, starting empty');
      return empty();
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.file);
  }
}
