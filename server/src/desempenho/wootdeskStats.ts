import { z } from 'zod';
import { businessMinutesBetween } from '../businessHours.js';
import type { Config } from '../config.js';

/**
 * Wootdesk numbers per agent for the current month (São Paulo).
 * Checked against the API on 2026-12-09: `csat_survey_responses/metrics?user_ids[]=` filters the answers but not
 * `total_sent_messages_count` (it stays account-wide), so the surveys sent to a person are counted as their
 * conversations resolved this month, which is when Wootdesk sends the survey.
 */
export interface WootdeskPersonStats {
  firstResponse: { ok: number; total: number };
  csat: { good: number; total: number; avg: number | null; sent: number };
}

/** Keyed by the agent name as Wootdesk shows it. */
export type WootdeskStatsFetcher = () => Promise<Map<string, WootdeskPersonStats>>;

const FIRST_RESPONSE_MIN = 30;
const MAX_PAGES = 40;
const SP_OFFSET_MS = 3 * 3_600_000;

const convSchema = z.object({
  data: z.object({
    payload: z.array(
      z.object({
        id: z.number(),
        status: z.string(),
        created_at: z.number(),
        first_reply_created_at: z.number().nullable().optional(),
        last_activity_at: z.number(),
        last_resolved_at: z.number().nullable().optional(),
        meta: z.object({
          assignee: z.object({ name: z.string() }).nullable().optional(),
          sender: z.object({ identifier: z.string().nullable().optional() }).nullable().optional(),
        }),
      }),
    ),
  }),
});
const csatSchema = z.array(
  z.object({
    rating: z.number(),
    conversation_id: z.number(),
    assigned_agent: z.object({ name: z.string() }).nullable().optional(),
  }),
);

function monthStartUnix(now: Date): number {
  const local = new Date(now.getTime() - SP_OFFSET_MS);
  return (Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) + SP_OFFSET_MS) / 1000;
}

export function createWootdeskStats(
  cfg: Config['wootdesk'],
  holidays: string[],
  fetchFn: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): WootdeskStatsFetcher {
  const base = `${cfg.url}/api/v1/accounts/${cfg.accountId}`;

  async function get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const res = await fetchFn(`${base}${path}`, { headers: { api_access_token: cfg.token } });
    if (!res.ok) throw new Error(`wootdesk http ${res.status} ${path.split('?')[0]}`);
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) throw new Error(`wootdesk unexpected response ${path.split('?')[0]}`);
    return parsed.data;
  }

  return async () => {
    const at = now();
    const since = monthStartUnix(at);
    const until = Math.floor(at.getTime() / 1000);
    const out = new Map<string, WootdeskPersonStats>();
    const of = (name: string): WootdeskPersonStats => {
      let s = out.get(name);
      if (!s) out.set(name, (s = { firstResponse: { ok: 0, total: 0 }, csat: { good: 0, total: 0, avg: null, sent: 0 } }));
      return s;
    };
    const assigneeOf = new Map<number, string>();

    // Newest activity first: stop at the first page entirely before the month.
    for (let page = 1; page <= MAX_PAGES; page++) {
      const list = (await get(`/conversations?status=all&assignee_type=all&page=${page}`, convSchema)).data.payload;
      if (list.length === 0) break;
      for (const c of list) {
        const agent = c.meta.assignee?.name;
        if (!agent) continue;
        assigneeOf.set(c.id, agent);
        if (c.meta.sender?.identifier?.endsWith('@g.us')) continue;
        if (c.status === 'resolved' && (c.last_resolved_at ?? 0) >= since) of(agent).csat.sent += 1;
        if (c.created_at < since) continue;
        const created = new Date(c.created_at * 1000);
        const fr = of(agent).firstResponse;
        if (c.first_reply_created_at) {
          fr.total += 1;
          if (businessMinutesBetween(created, new Date(c.first_reply_created_at * 1000), holidays) <= FIRST_RESPONSE_MIN) fr.ok += 1;
        } else if (businessMinutesBetween(created, at, holidays) > FIRST_RESPONSE_MIN) {
          fr.total += 1; // still unanswered and already late
        }
      }
      if (list.every((c) => c.last_activity_at < since)) break;
    }

    const sums = new Map<string, number>();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const answers = await get(`/csat_survey_responses?since=${since}&until=${until}&page=${page}`, csatSchema);
      if (answers.length === 0) break;
      for (const a of answers) {
        const agent = a.assigned_agent?.name ?? assigneeOf.get(a.conversation_id);
        if (!agent) continue;
        const cs = of(agent).csat;
        cs.total += 1;
        if (a.rating >= 4) cs.good += 1;
        sums.set(agent, (sums.get(agent) ?? 0) + a.rating);
      }
    }
    for (const [agent, s] of out) {
      if (s.csat.total > 0) s.csat.avg = Math.round(((sums.get(agent) ?? 0) / s.csat.total) * 100) / 100;
      s.csat.sent = Math.max(s.csat.sent, s.csat.total);
    }
    return out;
  };
}
