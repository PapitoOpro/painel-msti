import { z } from 'zod';
import type { Config } from '../config.js';
import { logger } from '../logger.js';
import type { Collector, ThreeCxData } from '../types.js';

const TOKEN_MARGIN_MS = 5 * 60_000;

const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number() });
const activeCallsSchema = z.object({ value: z.array(z.object({ Status: z.string(), Callee: z.string().nullable().optional() })) });
const queuePerfSchema = z.object({
  value: z.array(z.object({ QueueDn: z.string(), QueueReceivedCount: z.number(), QueueAnsweredCount: z.number() })),
});
const usersSchema = z.object({
  value: z.array(
    z.object({
      DisplayName: z.string(),
      IsRegistered: z.boolean(),
      CurrentProfileName: z.string().nullable().optional(),
      Enabled: z.boolean(),
    }),
  ),
});

// Never request the full Users entity: it carries VMPIN and extension passwords.
const ACTIVE_CALLS = '/xapi/v1/ActiveCalls?$select=Id,Status,Callee';
const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo, no DST
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

function startOfTodaySaoPaulo(nowMs: number): number {
  const local = nowMs - SP_OFFSET_MS;
  return local - (local % 86_400_000) + SP_OFFSET_MS;
}
const USERS = '/xapi/v1/Users?$select=DisplayName,IsRegistered,CurrentProfileName,Enabled';

export function createThreeCxCollector(
  cfg: Config,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
): Collector<ThreeCxData> {
  const { url, clientId, clientSecret } = cfg.threecx;
  let token: { value: string; expiresAt: number } | null = null;

  async function getToken(force = false): Promise<string> {
    if (!force && token && token.expiresAt - TOKEN_MARGIN_MS > now()) return token.value;
    const res = await fetchFn(`${url}/connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' }),
    });
    if (!res.ok) throw new Error(`threecx token http ${res.status}`);
    const parsed = tokenSchema.safeParse(await res.json());
    if (!parsed.success) throw new Error('threecx unexpected token response');
    token = { value: parsed.data.access_token, expiresAt: now() + parsed.data.expires_in * 1000 };
    return token.value;
  }

  async function get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const label = path.split('?')[0];
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetchFn(`${url}${path}`, { headers: { authorization: `Bearer ${await getToken(attempt > 0)}` } });
      if (res.status === 401 && attempt === 0) continue;
      if (!res.ok) throw new Error(`threecx http ${res.status} ${label}`);
      const parsed = schema.safeParse(await res.json());
      if (!parsed.success) throw new Error(`threecx unexpected response ${label}`);
      return parsed.data;
    }
    throw new Error(`threecx http 401 ${label}`);
  }

  /** Received minus answered today, only for the counted queues. null when the report is unavailable. */
  async function missedToday(counted: Set<string>): Promise<number | null> {
    const to = now();
    const path =
      `/xapi/v1/ReportQueuePerformanceOverview/Pbx.GetQueuePerformanceOverviewData(periodFrom=${iso(startOfTodaySaoPaulo(to))},` +
      `periodTo=${iso(to)},queueDns='',waitInterval='0:00:00')`;
    try {
      const report = await get(path, queuePerfSchema);
      const perQueue = new Map<string, { received: number; answered: number }>();
      for (const r of report.value) {
        // queue totals repeat on every agent row: take the max, never the sum
        const e = perQueue.get(r.QueueDn) ?? { received: 0, answered: 0 };
        perQueue.set(r.QueueDn, { received: Math.max(e.received, r.QueueReceivedCount), answered: Math.max(e.answered, r.QueueAnsweredCount) });
      }
      let missed = 0;
      for (const [dn, e] of perQueue) if (counted.has(dn)) missed += Math.max(0, e.received - e.answered);
      return missed;
    } catch (err) {
      logger.warn({ source: 'threecx', error: err instanceof Error ? err.message : String(err) }, 'missed-calls report unavailable');
      return null;
    }
  }

  return {
    id: 'threecx',
    async collect(): Promise<ThreeCxData> {
      const calls = await get(ACTIVE_CALLS, activeCallsSchema);
      const users = await get(USERS, usersSchema);
      const counted = new Set(cfg.threecx.countedQueues);
      const talking = calls.value.filter((c) => c.Status === 'Talking');
      const waiting = calls.value.filter((c) => c.Status !== 'Talking' && c.Callee && counted.has(c.Callee));

      return {
        activeCalls: talking.length,
        missedToday: await missedToday(counted),
        queueWaiting: waiting.length,
        agents: users.value
          .filter((u) => u.Enabled && u.IsRegistered)
          .map((u) => ({ name: u.DisplayName, status: u.CurrentProfileName ?? 'Unknown' })),
      };
    },
  };
}
