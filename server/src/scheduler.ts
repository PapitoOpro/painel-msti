import { logger } from './logger.js';
import type { Store } from './store.js';
import type { Collector, Snapshot } from './types.js';

const COLLECT_TIMEOUT_MS = 10_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

export function startScheduler(
  collectors: Collector<unknown>[],
  store: Store,
  intervalMs: number,
  now: () => Date = () => new Date(),
): { stop(): void } {
  let stopped = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const run = async (c: Collector<unknown>): Promise<void> => {
    if (stopped) return;
    try {
      const data = await withTimeout(c.collect(), COLLECT_TIMEOUT_MS);
      store.set(c.id, { status: 'ok', data, updatedAt: now().toISOString() } as never);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const prev = store.get()[c.id] as Snapshot[typeof c.id];
      logger.warn({ source: c.id, error: message }, 'collector failed');
      store.set(c.id, { ...prev, status: 'down', error: message } as never);
    }
    if (!stopped) {
      const t = setTimeout(() => {
        timers.delete(t);
        void run(c);
      }, intervalMs);
      timers.add(t);
    }
  };

  for (const c of collectors) void run(c);

  return {
    stop(): void {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
    },
  };
}
