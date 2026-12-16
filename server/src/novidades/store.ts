import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { logger } from '../logger.js';

const itemSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** Title of the "Expedição" page the release belongs to. */
  expedicao: z.string(),
  when: z.string(),
  url: z.string(),
  excerpt: z.string(),
  /** When the panel first saw it; null for what was already published when the panel started watching. */
  foundAt: z.string().nullable(),
});

const stateSchema = z.object({
  seeded: z.boolean(),
  items: z.array(itemSchema),
  /** Ids still waiting for the e-mail to go out (kept until a send works). */
  pending: z.array(z.string()),
});

export type Novidade = z.infer<typeof itemSchema>;
type State = z.infer<typeof stateSchema>;

const MAX_ITEMS = 300;
const empty = (): State => ({ seeded: false, items: [], pending: [] });

/** The TDN releases already seen, in a JSON file (atomic writes). */
export class NovidadesStore {
  private state: State;

  constructor(private readonly file: string) {
    this.state = this.load();
  }

  get seeded(): boolean {
    return this.state.seeded;
  }

  has(id: string): boolean {
    return this.state.items.some((i) => i.id === id);
  }

  items(): Novidade[] {
    return this.state.items;
  }

  pending(): Novidade[] {
    const ids = new Set(this.state.pending);
    return this.state.items.filter((i) => ids.has(i.id));
  }

  /**
   * New releases go in; known ones only get their title and date refreshed. The first call only records what
   * exists (nothing pending); afterwards every new release waits for the e-mail.
   */
  merge(found: Novidade[]): void {
    const byId = new Map(this.state.items.map((i) => [i.id, i]));
    const pending = new Set(this.state.pending);
    for (const f of found) {
      const known = byId.get(f.id);
      if (known) {
        byId.set(f.id, { ...known, title: f.title, when: f.when, expedicao: f.expedicao });
        continue;
      }
      byId.set(f.id, this.state.seeded ? f : { ...f, foundAt: null });
      if (this.state.seeded) pending.add(f.id);
    }
    const items = [...byId.values()].sort((a, b) => Date.parse(b.when) - Date.parse(a.when)).slice(0, MAX_ITEMS);
    const kept = new Set(items.map((i) => i.id));
    this.state = { seeded: true, items, pending: [...pending].filter((id) => kept.has(id)) };
    this.save();
  }

  clearPending(ids: string[]): void {
    const sent = new Set(ids);
    this.state = { ...this.state, pending: this.state.pending.filter((id) => !sent.has(id)) };
    this.save();
  }

  private load(): State {
    if (!existsSync(this.file)) return empty();
    try {
      const parsed = stateSchema.safeParse(JSON.parse(readFileSync(this.file, 'utf8')));
      if (parsed.success) return parsed.data;
      logger.warn({ file: this.file }, 'novidades: invalid file, starting empty');
    } catch (err) {
      logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'novidades: unreadable file, starting empty');
    }
    return empty();
  }

  private save(): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.file);
  }
}
