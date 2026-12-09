import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { logger } from '../logger.js';
import { spMonth } from './prazo.js';

export interface StageObservation {
  id: number;
  agent: string | null;
  /** In a concluded stage (closedStages), or with a conclusion date. */
  closed: boolean;
}

interface Seen {
  closed: boolean;
  agent: string | null;
  /** Who had the ticket when it was concluded: the reopen counts for them. */
  closedBy: string | null;
  seenAt: string;
}

interface State {
  stages: Record<string, Seen>;
  reopens: { id: number; agent: string; at: string }[];
}

const KEEP_MS = 90 * 86_400_000;
/** seenAt only needs day precision (for pruning): refreshing it at most twice a day keeps disk writes rare. */
const TOUCH_MS = 12 * 3_600_000;

/**
 * Reopens seen by comparing successive readings (the web board on every poll, the daily CSV): a ticket last seen
 * concluded and now open again. Reopening and concluding again between two readings is not seen.
 */
export class ReopenTracker {
  private state: State;

  constructor(private readonly file: string) {
    this.state = this.load();
  }

  observe(items: StageObservation[], at: Date): void {
    const now = at.toISOString();
    const cutoff = new Date(at.getTime() - KEEP_MS).toISOString();
    const touchBefore = new Date(at.getTime() - TOUCH_MS).toISOString();
    let dirty = false;
    for (const [id, s] of Object.entries(this.state.stages)) {
      if (s.seenAt < cutoff) {
        delete this.state.stages[id];
        dirty = true;
      }
    }
    const kept = this.state.reopens.filter((r) => r.at >= cutoff);
    if (kept.length !== this.state.reopens.length) dirty = true;
    this.state.reopens = kept;

    for (const item of items) {
      const prev = this.state.stages[item.id];
      // A reading taken before the last change seen (e.g. a report generated before a board poll) is stale.
      if (prev && now < prev.seenAt) continue;
      if (prev?.closed && !item.closed && prev.closedBy) this.state.reopens.push({ id: item.id, agent: prev.closedBy, at: now });
      const closedBy = item.closed ? (prev?.closed ? prev.closedBy : (item.agent ?? prev?.agent ?? null)) : null;
      const agent = item.agent ?? prev?.agent ?? null;
      if (prev && prev.closed === item.closed && prev.agent === agent && prev.closedBy === closedBy && prev.seenAt >= touchBefore) continue;
      this.state.stages[item.id] = { closed: item.closed, agent, closedBy, seenAt: now };
      dirty = true;
    }
    if (dirty) this.save();
  }

  count(agent: string, month: string): number {
    return this.state.reopens.filter((r) => r.agent === agent && spMonth(new Date(r.at)) === month).length;
  }

  private load(): State {
    if (!existsSync(this.file)) return { stages: {}, reopens: [] };
    try {
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as State;
      return s && typeof s.stages === 'object' && Array.isArray(s.reopens) ? s : { stages: {}, reopens: [] };
    } catch (err) {
      logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'desempenho: unreadable reopens file, starting empty');
      return { stages: {}, reopens: [] };
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.file);
  }
}
