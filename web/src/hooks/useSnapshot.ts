import { useEffect, useRef, useState } from 'react';
import type { Snapshot } from '../types';

export interface EventSourceLike {
  addEventListener(type: string, fn: (e: { data: string }) => void): void;
  close(): void;
  onerror: (() => void) | null;
}

const STALE_AFTER_MS = 90_000;
const RECONNECT_MS = 5_000;
const TICK_MS = 5_000;

export function isStale(snapshot: Snapshot | null, nowMs: number): boolean {
  if (!snapshot) return true;
  const times = [snapshot.wootdesk, snapshot.bomcontrole, snapshot.threecx].map((s) =>
    s.updatedAt ? Date.parse(s.updatedAt) : 0,
  );
  return nowMs - Math.max(...times) > STALE_AFTER_MS;
}

export function useSnapshot(
  createEs: (url: string) => EventSourceLike = (url) => new EventSource(url) as unknown as EventSourceLike,
): { snapshot: Snapshot | null; stale: boolean; authRequired: boolean } {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const factory = useRef(createEs);

  useEffect(() => {
    let cancelled = false;
    let es: EventSourceLike | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = (): void => {
      if (cancelled) return;
      es = factory.current('/api/stream');
      es.addEventListener('snapshot', (e) => setSnapshot(JSON.parse(e.data) as Snapshot));
      es.onerror = () => {
        es?.close();
        void (async () => {
          // an expired session also surfaces as a stream error: show the login instead of retrying forever
          try {
            const res = await fetch('/api/snapshot');
            if (res.status === 401) {
              if (!cancelled) setAuthRequired(true);
              return;
            }
          } catch {
            // offline: keep retrying
          }
          if (!cancelled) retry = setTimeout(connect, RECONNECT_MS);
        })();
      };
    };

    void (async () => {
      try {
        const res = await fetch('/api/snapshot');
        if (res.status === 401) {
          if (!cancelled) setAuthRequired(true);
          return;
        }
      } catch {
        // offline: the reconnect loop below keeps trying
      }
      connect();
    })();

    const tick = setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
      clearInterval(tick);
      es?.close();
    };
  }, []);

  return { snapshot, stale: isStale(snapshot, nowMs), authRequired };
}
