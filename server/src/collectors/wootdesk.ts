import { z } from 'zod';
import type { Config } from '../config.js';
import type { Collector, WootdeskData } from '../types.js';

const metaSchema = z.object({ meta: z.object({ all_count: z.number(), unassigned_count: z.number() }) });
const summarySchema = z.object({ avg_first_response_time: z.number().nullable() });
const listSchema = z.object({
  data: z.object({
    payload: z.array(z.object({ meta: z.object({ assignee: z.object({ name: z.string() }).nullable().optional() }) })),
  }),
});

const MAX_PAGES = 20;
const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo (UTC-3, sem horario de verao)

function startOfTodaySaoPaulo(now: Date): number {
  const local = now.getTime() - SP_OFFSET_MS;
  const dayStart = local - (local % 86_400_000);
  return Math.floor((dayStart + SP_OFFSET_MS) / 1000);
}

export function createWootdeskCollector(
  cfg: Config,
  fetchFn: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Collector<WootdeskData> {
  const { url, accountId, token } = cfg.wootdesk;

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
      const since = startOfTodaySaoPaulo(now());
      const until = Math.floor(now().getTime() / 1000);

      const [meta, summary] = await Promise.all([
        get(`${a1}/conversations/meta?status=open`, metaSchema),
        get(`/api/v2/accounts/${accountId}/reports/summary?type=account&since=${since}&until=${until}`, summarySchema),
      ]);

      const perAgent = new Map<string, number>();
      for (let page = 1; page <= MAX_PAGES; page++) {
        const list = await get(`${a1}/conversations?status=open&assignee_type=assigned&page=${page}`, listSchema);
        if (list.data.payload.length === 0) break;
        for (const c of list.data.payload) {
          const name = c.meta.assignee?.name;
          if (name) perAgent.set(name, (perAgent.get(name) ?? 0) + 1);
        }
      }

      return {
        open: meta.meta.all_count,
        unassigned: meta.meta.unassigned_count,
        firstResponseAvgSec: summary.avg_first_response_time,
        byAgent: [...perAgent.entries()].map(([name, open]) => ({ name, open })).sort((x, y) => y.open - x.open),
      };
    },
  };
}
