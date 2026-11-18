import type { AgentStatus, StatusEvent } from './types.js';

export type { AgentStatus, StatusEvent };

const MAX_EVENTS = 200;

export class StatusTracker {
  private previous: Map<string, AgentStatus> | null = null;
  private events: StatusEvent[] = [];

  update(agents: { name: string; status: AgentStatus }[], now: Date): void {
    const current = new Map(agents.map((a) => [a.name, a.status]));
    if (this.previous) {
      for (const [name, to] of current) {
        const from = this.previous.get(name);
        if (from !== undefined && from !== to) this.events.unshift({ name, from, to, ts: now.toISOString() });
      }
      this.events = this.events.slice(0, MAX_EVENTS);
    }
    this.previous = current;
  }

  recent(): StatusEvent[] {
    return this.events;
  }
}
