import { z } from 'zod';
import { businessMinutesBetween } from '../businessHours.js';
import type { Config } from '../config.js';
import { safeName } from '../privacy.js';
import { classifyConversation } from '../sla.js';
import { StatusTracker } from '../statusTracker.js';
import type { AgentStatus, Collector, ConvRef, WootdeskData } from '../types.js';

const metaSchema = z.object({ meta: z.object({ all_count: z.number(), unassigned_count: z.number() }) });
const summarySchema = z.object({ avg_first_response_time: z.number().nullable() });
const agentsSchema = z.array(z.object({ name: z.string(), availability_status: z.string().nullable().optional() }));
const listSchema = z.object({
  data: z.object({
    payload: z.array(
      z.object({
        id: z.number(),
        waiting_since: z.number().nullable().optional(),
        meta: z.object({
          assignee: z.object({ name: z.string() }).nullable().optional(),
          sender: z
            .object({ name: z.string().nullable().optional(), identifier: z.string().nullable().optional() })
            .nullable()
            .optional(),
        }),
      }),
    ),
  }),
});

const MAX_PAGES = 20;
const BACKLOG_AFTER_MIN = 9 * 60; // one business day (09:00-18:00)
const isGroup = (identifier: string | null | undefined): boolean => Boolean(identifier?.endsWith('@g.us'));
const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo (UTC-3, sem horario de verao)

function startOfTodaySaoPaulo(now: Date): number {
  const local = now.getTime() - SP_OFFSET_MS;
  const dayStart = local - (local % 86_400_000);
  return Math.floor((dayStart + SP_OFFSET_MS) / 1000);
}

const toStatus = (s: string | null | undefined): AgentStatus => (s === 'online' || s === 'busy' ? s : 'offline');

export function createWootdeskCollector(
  cfg: Config,
  fetchFn: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Collector<WootdeskData> {
  const { url, accountId, token } = cfg.wootdesk;
  const tracker = new StatusTracker();

  async function get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const res = await fetchFn(`${url}${path}`, { headers: { api_access_token: token } });
    if (!res.ok) throw new Error(`wootdesk http ${res.status} ${path.split('?')[0]}`);
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) throw new Error(`wootdesk unexpected response ${path.split('?')[0]}`);
    return parsed.data;
  }

  return {
    id: 'wootdesk',
    async collect(): Promise<WootdeskData> {
      const a1 = `/api/v1/accounts/${accountId}`;
      const at = now();
      const since = startOfTodaySaoPaulo(at);
      const until = Math.floor(at.getTime() / 1000);

      const [meta, summary, agents] = await Promise.all([
        get(`${a1}/conversations/meta?status=open`, metaSchema),
        get(`/api/v2/accounts/${accountId}/reports/summary?type=account&since=${since}&until=${until}`, summarySchema),
        get(`${a1}/agents`, agentsSchema),
      ]);

      const agentsStatus = agents
        .filter((a) => !cfg.ignoreAgents.includes(a.name))
        .map((a) => ({ name: a.name, status: toStatus(a.availability_status) }));
      tracker.update(agentsStatus, at);

      const perAgent = new Map<string, number>();
      const overdue: ConvRef[] = [];
      const near: ConvRef[] = [];
      const backlog: ConvRef[] = [];
      const groups: ConvRef[] = [];
      const outside: (ConvRef & { at: number })[] = [];

      for (let page = 1; page <= MAX_PAGES; page++) {
        const list = await get(`${a1}/conversations?status=open&assignee_type=all&page=${page}`, listSchema);
        if (list.data.payload.length === 0) break;
        for (const c of list.data.payload) {
          const assignee = c.meta.assignee?.name ?? null;
          if (assignee) perAgent.set(assignee, (perAgent.get(assignee) ?? 0) + 1);
          const waiting = c.waiting_since ? c.waiting_since : null; // 0 = nobody waiting
          const waitingMin = waiting === null ? 0 : Math.round(businessMinutesBetween(new Date(waiting * 1000), at, cfg.sla.holidays));
          const ref: ConvRef = { id: c.id, contact: safeName(c.meta.sender?.name), assignee, waitingMin };
          if (isGroup(c.meta.sender?.identifier)) {
            groups.push(ref);
            continue;
          }
          const state = classifyConversation(waiting, at, cfg.sla);
          if (waiting === null || state === 'ok' || state === 'waiting_customer') continue;
          if (state === 'overdue' && waitingMin > BACKLOG_AFTER_MIN) backlog.push(ref);
          else if (state === 'overdue') overdue.push(ref);
          else if (state === 'near') near.push(ref);
          else outside.push({ ...ref, at: waiting });
        }
      }

      const byWait = (x: ConvRef, y: ConvRef): number => y.waitingMin - x.waitingMin;
      outside.sort((x, y) => x.at - y.at);

      return {
        open: meta.meta.all_count,
        unassigned: meta.meta.unassigned_count,
        firstResponseAvgSec: summary.avg_first_response_time,
        byAgent: [...perAgent.entries()].map(([name, open]) => ({ name, open })).sort((x, y) => y.open - x.open),
        agentsStatus,
        statusEvents: tracker.recent(),
        sla: {
          limitMin: cfg.sla.limitMin,
          overdue: overdue.sort(byWait),
          near: near.sort(byWait),
          backlog: backlog.sort(byWait),
          groups: groups.sort(byWait),
          outsideHours: {
            count: outside.length,
            oldestAt: outside[0] ? new Date(outside[0].at * 1000).toISOString() : null,
            conversations: outside.map(({ at: _at, ...ref }) => ref),
          },
        },
      };
    },
  };
}
