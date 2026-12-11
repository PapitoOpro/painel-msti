import { z } from 'zod';
import type { Config } from '../config.js';
import { logger } from '../logger.js';
import type { Collector, ThreeCxAbandoned, ThreeCxAnswered, ThreeCxData } from '../types.js';
import { callLogRowSchema, classifyAbandoned } from './threecxAbandoned.js';

const TOKEN_MARGIN_MS = 5 * 60_000;

const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number() });
const activeCallsSchema = z.object({
  value: z.array(
    z.object({
      Status: z.string(),
      Caller: z.string().nullable().optional(),
      Callee: z.string().nullable().optional(),
      EstablishedAt: z.string().nullable().optional(),
      ServerNow: z.string().nullable().optional(),
    }),
  ),
});
const queuePerfSchema = z.object({
  value: z.array(z.object({
      QueueDn: z.string(),
      QueueReceivedCount: z.number().nullable().optional(),
      QueueAnsweredCount: z.number().nullable().optional(),
      ExtensionDisplayName: z.string().nullable().optional(),
      ExtensionAnsweredCount: z.number().nullable().optional(),
      TalkTime: z.string().nullable().optional(),
    })),
});
const usersSchema = z.object({
  value: z.array(
    z.object({
      Number: z.string(),
      DisplayName: z.string(),
      IsRegistered: z.boolean(),
      CurrentProfileName: z.string().nullable().optional(),
      QueueStatus: z.string().nullable().optional(),
      Enabled: z.boolean(),
    }),
  ),
});

// Never request the full Users entity: it carries VMPIN and extension passwords.
// Caller/Callee are only used here to find the agent's extension; they are never returned.
const ACTIVE_CALLS = '/xapi/v1/ActiveCalls?$select=Id,Status,Caller,Callee,EstablishedAt,ServerNow';
const USERS = '/xapi/v1/Users?$select=Number,DisplayName,IsRegistered,CurrentProfileName,QueueStatus,Enabled';
const callLogSchema = z.object({ value: z.array(callLogRowSchema) });
const CALL_LOG_PAGE = 1000;
const CALL_LOG_MAX_PAGES = 10;
const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo, no DST
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

function startOfTodaySaoPaulo(nowMs: number): number {
  const local = nowMs - SP_OFFSET_MS;
  return local - (local % 86_400_000) + SP_OFFSET_MS;
}

const PROFILE_LABELS: Record<string, string> = {
  Available: 'Disponível',
  Away: 'Ausente',
  'Out of office': 'Fora do escritório',
  'Do not disturb': 'Não perturbe',
};

export function statusLabel(profile: string | null | undefined): string {
  if (!profile) return 'Desconhecido';
  if (/^Custom \d+$/i.test(profile)) return 'Personalizado';
  return PROFILE_LABELS[profile] ?? profile;
}

const PROFILE_ORDER = ['Disponível', 'Ausente'];
const rank = (label: string): number => {
  const i = PROFILE_ORDER.indexOf(label);
  return i === -1 ? PROFILE_ORDER.length : i;
};

/** ISO 8601 ("PT1H2M3.5S", what 3CX returns) or "[d.]hh:mm:ss" to whole seconds; 0 when unparseable. */
function talkSeconds(t: string | null | undefined): number {
  const iso8601 = t?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
  if (iso8601) return Math.floor(Number(iso8601[1] ?? 0) * 86_400 + Number(iso8601[2] ?? 0) * 3600 + Number(iso8601[3] ?? 0) * 60 + Number(iso8601[4] ?? 0));
  const clock = t?.match(/^(?:(\d+)\.)?(\d+):(\d{2}):(\d{2})/);
  return clock ? Number(clock[1] ?? 0) * 86_400 + Number(clock[2]) * 3600 + Number(clock[3]) * 60 + Number(clock[4]) : 0;
}

interface QueueReport {
  missed: number;
  answered: number;
  byAgent: ThreeCxAnswered[];
}

/** Internal parties look like "1001 Ana"; external ones look like "55 11999990000 (11999990000)". */
const extensionOf = (party: string | null | undefined): string | null => party?.match(/^(\d{2,6})\s/)?.[1] ?? null;

export function createThreeCxCollector(
  cfg: Config,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
  /** Most time a poll waits for the call log; the 3CX card must not wait on it (scheduler timeout is 10 s). */
  callLogBudgetMs = 4000,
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

  /** Today's queue report for the counted queues. null when the report is unavailable. */
  async function queueReport(counted: Set<string>, ignored: Set<string>): Promise<QueueReport | null> {
    const to = now();
    const path =
      `/xapi/v1/ReportQueuePerformanceOverview/Pbx.GetQueuePerformanceOverviewData(periodFrom=${iso(startOfTodaySaoPaulo(to))},` +
      `periodTo=${iso(to)},queueDns='',waitInterval='0:00:00')`;
    try {
      const report = await get(path, queuePerfSchema);
      const perQueue = new Map<string, { received: number; answered: number }>();
      const perAgent = new Map<string, ThreeCxAnswered>();
      for (const r of report.value) {
        if (!counted.has(r.QueueDn)) continue;
        // queue totals repeat on every agent row: take the max, never the sum
        const e = perQueue.get(r.QueueDn) ?? { received: 0, answered: 0 };
        perQueue.set(r.QueueDn, { received: Math.max(e.received, r.QueueReceivedCount ?? 0), answered: Math.max(e.answered, r.QueueAnsweredCount ?? 0) });
        const name = r.ExtensionDisplayName;
        if (!name || ignored.has(name)) continue;
        const a = perAgent.get(name) ?? { name, answered: 0, talkSec: 0 };
        a.answered += r.ExtensionAnsweredCount ?? 0;
        a.talkSec += talkSeconds(r.TalkTime);
        perAgent.set(name, a);
      }
      let missed = 0;
      let answered = 0;
      for (const e of perQueue.values()) {
        missed += Math.max(0, e.received - e.answered);
        answered += e.answered;
      }
      const byAgent = [...perAgent.values()].filter((a) => a.answered > 0).sort((a, b) => b.answered - a.answered || a.name.localeCompare(b.name));
      return { missed, answered, byAgent };
    } catch (err) {
      logger.warn({ source: 'threecx', error: err instanceof Error ? err.message : String(err) }, 'queue report unavailable');
      return null;
    }
  }

  /** Today's abandoned calls in the counted queues with their callback outcome. null when the call log is unavailable. */
  async function abandonedToday(counted: Set<string>, ignored: Set<string>): Promise<ThreeCxAbandoned[] | null> {
    const to = now();
    const base =
      `/xapi/v1/ReportCallLogData/Pbx.GetCallLogData(periodFrom=${iso(startOfTodaySaoPaulo(to))},periodTo=${iso(to)},` +
      `sourceType=0,sourceFilter='',destinationType=0,destinationFilter='',callsType=0,callTimeFilterType=0,` +
      `callTimeFilterFrom='0:00:00',callTimeFilterTo='0:00:00',hidePcalls=true)`;
    try {
      const rows: z.infer<typeof callLogRowSchema>[] = [];
      for (let page = 0; page < CALL_LOG_MAX_PAGES; page++) {
        const { value } = await get(`${base}?$top=${CALL_LOG_PAGE}&$skip=${page * CALL_LOG_PAGE}`, callLogSchema);
        rows.push(...value);
        if (value.length < CALL_LOG_PAGE) break;
      }
      return classifyAbandoned(rows, counted, ignored);
    } catch (err) {
      // the message never carries phone numbers: only the http status and the path without query
      logger.warn({ source: 'threecx', error: err instanceof Error ? err.message : String(err) }, 'call log unavailable');
      return null;
    }
  }

  // A slow call log never holds the card: wait at most callLogBudgetMs, keep the fetch running and use its result next poll.
  let abandonedLast: ThreeCxAbandoned[] | null = null;
  let abandonedInFlight: Promise<void> | null = null;
  async function abandonedWithinBudget(counted: Set<string>, ignored: Set<string>): Promise<ThreeCxAbandoned[] | null> {
    if (!abandonedInFlight) {
      abandonedInFlight = abandonedToday(counted, ignored)
        .then((r) => {
          abandonedLast = r;
        })
        .finally(() => {
          abandonedInFlight = null;
        });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const budget = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, callLogBudgetMs);
    });
    await Promise.race([abandonedInFlight, budget]);
    clearTimeout(timer);
    return abandonedLast;
  }

  return {
    id: 'threecx',
    async collect(): Promise<ThreeCxData> {
      const active = await get(ACTIVE_CALLS, activeCallsSchema);
      const users = await get(USERS, usersSchema);
      const counted = new Set(cfg.threecx.countedQueues);

      const ignored = new Set(cfg.threecx.ignoreAgents);
      const nameByExt = new Map(users.value.filter((u) => u.Enabled).map((u) => [u.Number, u.DisplayName]));
      const isIgnored = (ext: string): boolean => ignored.has(nameByExt.get(ext) ?? '');
      const talkingAll = active.value.filter((c) => c.Status === 'Talking');
      const waiting = active.value.filter((c) => c.Status !== 'Talking' && c.Callee && counted.has(c.Callee));

      const inCall = new Set<string>();
      const parsed = talkingAll
        .map((c) => {
          const agents: string[] = [];
          let touchesIgnored = false;
          for (const party of [c.Caller, c.Callee]) {
            const ext = extensionOf(party);
            const name = ext ? nameByExt.get(ext) : undefined;
            if (!ext || !name) continue;
            if (isIgnored(ext)) {
              touchesIgnored = true;
              continue;
            }
            inCall.add(ext);
            agents.push(name);
          }
          const started = c.EstablishedAt ? Date.parse(c.EstablishedAt) : NaN;
          const current = c.ServerNow ? Date.parse(c.ServerNow) : NaN;
          const seconds = Number.isNaN(started) || Number.isNaN(current) ? 0 : Math.max(0, Math.floor((current - started) / 1000));
          return { agents, seconds, onlyIgnored: touchesIgnored && agents.length === 0 };
        })
        // maintenance calls on an ignored extension are not customer service
        .filter((c) => !c.onlyIgnored)
        .sort((a, b) => b.seconds - a.seconds);
      const calls = parsed.map(({ agents, seconds }) => ({ agents, seconds }));

      const enabled = users.value.filter((u) => u.Enabled && !ignored.has(u.DisplayName));
      const agents = enabled
        .filter((u) => u.IsRegistered || inCall.has(u.Number))
        .map((u) => ({
          name: u.DisplayName,
          status: statusLabel(u.CurrentProfileName),
          inCall: inCall.has(u.Number),
          queueLoggedIn: u.QueueStatus === 'LoggedIn',
        }))
        .sort((a, b) => Number(b.inCall) - Number(a.inCall) || rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));

      // sequential on purpose: 3CX keeps one token per client, parallel 401 retries would revoke each other's token
      const report = await queueReport(counted, ignored);
      const abandoned = await abandonedWithinBudget(counted, ignored);
      return {
        activeCalls: calls.length,
        missedToday: report?.missed ?? null,
        answeredToday: report?.answered ?? null,
        answeredByAgent: report?.byAgent ?? [],
        queueWaiting: waiting.length,
        longCallMin: cfg.threecx.longCallMin,
        disconnected: enabled.filter((u) => !u.IsRegistered && !inCall.has(u.Number)).length,
        agents,
        calls,
        abandonedToday: abandoned,
      };
    },
  };
}
