import { z } from 'zod';
import type { Config } from '../config.js';
import type { Collector, ThreeCxData } from '../types.js';

const TOKEN_MARGIN_MS = 5 * 60_000;

const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number() });
const activeCallsSchema = z.object({ value: z.array(z.object({ Status: z.string(), Callee: z.string().nullable().optional() })) });
const queuesSchema = z.object({ value: z.array(z.object({ Number: z.string() })) });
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
const QUEUES = '/xapi/v1/Queues?$select=Number';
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

  return {
    id: 'threecx',
    async collect(): Promise<ThreeCxData> {
      const calls = await get(ACTIVE_CALLS, activeCallsSchema);
      const queues = await get(QUEUES, queuesSchema);
      const users = await get(USERS, usersSchema);

      const queueNumbers = new Set(queues.value.map((q) => q.Number));
      const talking = calls.value.filter((c) => c.Status === 'Talking');
      const waiting = calls.value.filter((c) => c.Status !== 'Talking' && c.Callee && queueNumbers.has(c.Callee));

      return {
        activeCalls: talking.length,
        // Call history/reports return 403 for this API client (edition/permission); revisit with Telepol.
        missedToday: null,
        queueWaiting: waiting.length,
        agents: users.value
          .filter((u) => u.Enabled && u.IsRegistered)
          .map((u) => ({ name: u.DisplayName, status: u.CurrentProfileName ?? 'Unknown' })),
      };
    },
  };
}
