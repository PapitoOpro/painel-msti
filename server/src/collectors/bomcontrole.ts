import { logger } from '../logger.js';
import type { BomControleData, BomControlePeriod, BomControleTicketIds, Collector, PeriodId, TicketIdsInPeriod } from '../types.js';
import type { TicketEvent } from './bomcontroleEvents.js';
import type { Cursor, EventLog } from './bomcontroleLog.js';
import type { Mailbox } from './bomcontroleMailboxes.js';
import type { ReportFetcher, ReportSnapshot } from './bomcontroleReport.js';
import { parseReport } from './bomcontroleReport.js';
import type { WebTicket, WebTicketFetcher } from './bomcontroleWeb.js';

export type MailboxSync = (mailbox: Mailbox, cursor: Cursor | undefined) => Promise<{ events: TicketEvent[]; cursor: Cursor }>;

const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo, no DST
const INITIAL_STAGE = 'Fazer';

const spDay = (d: Date | string): string => new Date(new Date(d).getTime() - SP_OFFSET_MS).toISOString().slice(0, 10);
const norm = (s: string): string => s.trim().toLowerCase();

interface Ticket {
  /** Bom Controle's ticket number; unknown for report rows no notification has been matched to. */
  number?: number;
  stage?: string;
  agent?: string;
  createdAt?: string;
  /** First time the ticket reached a closed stage (cleared if it is reopened), and who had it then. */
  closedAt?: string;
  closedBy?: string;
}

export interface ReduceOptions {
  closedStages: string[];
  mailboxes: Mailbox[];
  now: Date;
  /** Latest scheduled report: the starting point, which the events after it are applied on top of. */
  report?: ReportSnapshot | null;
  /** Tickets read straight from the Service Desk board: exact, so when present they replace report and events. */
  live?: { tickets: WebTicket[]; at: string } | null;
  /** Bom Controle archives ("Fechado") a ticket this many days after it is marked "Feito". Default 2. */
  autoCloseDays?: number;
}

/** Newest first, like the board. */
const newestFirst = (ids: number[]): number[] => [...ids].sort((a, b) => b - a);
const push = (list: number[], n: number | undefined): void => {
  if (n !== undefined) list.push(n);
};

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Offsets from today (São Paulo), both ends inclusive. */
const RANGES: Record<PeriodId, [number, number]> = { today: [0, 0], yesterday: [-1, -1], week: [-6, 0], month: [-29, 0] };
/** The report is generated a little before it is e-mailed: events from this long before are replayed too (idempotent). */
const REPORT_OVERLAP_MS = 15 * 60_000;

/**
 * Current state of every ticket. The scheduled report is exact but old; the notification e-mails are live but
 * blind to the actions of whoever receives them, so they are only trusted for what happened after the report.
 * Without a report the state comes from the events alone (tickets with a known stage).
 */
export function buildBomControleData(events: TicketEvent[], opts: ReduceOptions): BomControleData {
  const closed = new Set(opts.closedStages.map(norm));
  const techByEmail = new Map(opts.mailboxes.filter((m) => m.role === 'tecnico').map((m) => [m.email, m.name]));
  const supportNames = new Set(opts.mailboxes.filter((m) => m.role === 'apoio').map((m) => norm(m.name)));
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));

  const tickets = new Map<string, Ticket>();
  const rowsByKey = new Map<string, string[]>(); // report rows still free to be matched by an event
  const idByNumber = new Map<number, string>();
  const live = opts.live ?? null;
  const autoCloseDays = opts.autoCloseDays ?? 2;
  const report = live ? null : (opts.report ?? null);
  for (const [i, r] of (report?.rows ?? []).entries()) {
    const id = `r${i}`;
    tickets.set(id, { stage: r.stage, agent: r.agent, createdAt: r.openedAt, closedAt: r.closedAt, closedBy: r.closedAt ? r.agent : undefined });
    rowsByKey.set(r.key, [...(rowsByKey.get(r.key) ?? []), id]);
  }
  for (const w of live?.tickets ?? []) {
    const isClosed = closed.has(norm(w.stage));
    // An archived ticket's last update is the automatic closing; the technician finished it that many days before.
    const doneAt = norm(w.stage) === 'fechado' ? new Date(new Date(w.updatedAt).getTime() - autoCloseDays * 86_400_000).toISOString() : w.updatedAt;
    tickets.set(`w${w.id}`, { number: w.id, stage: w.stage, agent: w.agent ?? undefined, createdAt: w.openedAt, closedAt: isClosed ? doneAt : undefined, closedBy: isClosed ? (w.agent ?? undefined) : undefined });
  }
  // Latest-opened rows first: when titles repeat, a notification most likely belongs to the newest one.
  for (const ids of rowsByKey.values()) ids.sort((a, b) => (tickets.get(b)!.createdAt ?? '').localeCompare(tickets.get(a)!.createdAt ?? ''));
  const since = report ? new Date(report.sentAt).getTime() - REPORT_OVERLAP_MS : -Infinity;

  for (const e of live ? [] : sorted) {
    if (new Date(e.at).getTime() < since) continue;
    let id = idByNumber.get(e.ticket);
    if (!id) {
      const rowId = e.kind === 'created' ? undefined : rowsByKey.get(e.key)?.shift();
      id = rowId ?? `t${e.ticket}`;
      idByNumber.set(e.ticket, id);
    }
    const t = tickets.get(id) ?? {};
    tickets.set(id, t);
    t.number = e.ticket;
    if (e.kind === 'created') {
      t.createdAt = e.at;
      t.stage ??= INITIAL_STAGE;
    }
    if (e.agent) t.agent = e.agent;
    else if (!t.agent) {
      // Notifications go to the agent on the ticket: a single technician among the recipients is the agent.
      const techs = [...new Set(e.to.map((a) => techByEmail.get(a)).filter((n): n is string => !!n))];
      if (techs.length === 1) t.agent = techs[0];
    }
    if (e.stage) {
      t.stage = e.stage;
      if (!closed.has(norm(e.stage))) {
        t.closedAt = undefined;
        t.closedBy = undefined;
      } else if (!t.closedAt) {
        t.closedAt = e.at;
        t.closedBy = t.agent;
      }
    }
  }

  const byAgent = new Map<string, number>();
  const byStage = new Map<string, number>();
  const finished = new Map<string, number>();
  // Every technician gets a row, even with no ticket; keyed by the name Bom Controle prints.
  const agentStages = new Map<string, Map<string, number>>(opts.mailboxes.filter((m) => m.role === 'tecnico').map((m) => [m.name, new Map()]));
  const openIds: number[] = [];
  const finishedIds: number[] = [];
  const agentStageIds: Record<string, Record<string, number[]>> = {};
  let open = 0;
  for (const t of tickets.values()) {
    if (!t.stage) continue;
    if (t.agent && !supportNames.has(norm(t.agent)) && norm(t.stage) !== 'fechado') {
      const stages = agentStages.get(t.agent) ?? new Map<string, number>();
      stages.set(t.stage, (stages.get(t.stage) ?? 0) + 1);
      agentStages.set(t.agent, stages);
      const byStage = (agentStageIds[t.agent] ??= {});
      push((byStage[t.stage] ??= []), t.number);
    }
    if (closed.has(norm(t.stage))) {
      // Done by the technician but not yet archived by Bom Controle ("Fechado" tickets are history, not listed).
      if (norm(t.stage) !== 'fechado') {
        finished.set(t.stage, (finished.get(t.stage) ?? 0) + 1);
        push(finishedIds, t.number);
      }
      continue;
    }
    open++;
    push(openIds, t.number);
    byStage.set(t.stage, (byStage.get(t.stage) ?? 0) + 1);
    if (t.agent && !supportNames.has(norm(t.agent))) byAgent.set(t.agent, (byAgent.get(t.agent) ?? 0) + 1);
  }

  const today = spDay(opts.now);
  const periodIds = {} as BomControleTicketIds['periods'];
  const period = (id: PeriodId): BomControlePeriod => {
    const offsets = RANGES[id];
    const from = addDays(today, offsets[0]);
    const to = addDays(today, offsets[1]);
    const within = (at: string | undefined): boolean => !!at && spDay(at) >= from && spDay(at) <= to;
    const agents = new Map<string, { opened: number; closed: number }>();
    const ids: TicketIdsInPeriod = { opened: [], closed: [] };
    const agentIds: Record<string, TicketIdsInPeriod> = {};
    const bump = (name: string | undefined, k: 'opened' | 'closed', n: number | undefined): void => {
      if (!name || supportNames.has(norm(name))) return;
      const row = agents.get(name) ?? { opened: 0, closed: 0 };
      row[k]++;
      agents.set(name, row);
      push((agentIds[name] ??= { opened: [], closed: [] })[k], n);
    };
    let opened = 0;
    let closedCount = 0;
    for (const t of tickets.values()) {
      if (within(t.createdAt)) {
        opened++;
        push(ids.opened, t.number);
        bump(t.agent, 'opened', t.number);
      }
      if (within(t.closedAt)) {
        closedCount++;
        push(ids.closed, t.number);
        bump(t.closedBy ?? t.agent, 'closed', t.number);
      }
    }
    const byNewest = (p: TicketIdsInPeriod): TicketIdsInPeriod => ({ opened: newestFirst(p.opened), closed: newestFirst(p.closed) });
    periodIds[id] = { ...byNewest(ids), byAgent: Object.fromEntries(Object.entries(agentIds).map(([name, p]) => [name, byNewest(p)])) };
    return {
      from,
      to,
      opened,
      closed: closedCount,
      byAgent: [...agents]
        .sort((a, b) => b[1].opened + b[1].closed - (a[1].opened + a[1].closed) || a[0].localeCompare(b[0]))
        .map(([name, v]) => ({ name, ...v })),
    };
  };

  const periods = Object.fromEntries((Object.keys(RANGES) as PeriodId[]).map((id) => [id, period(id)])) as Record<PeriodId, BomControlePeriod>;
  return {
    lastEventAt: sorted.at(-1)?.at ?? null,
    reportAt: report?.sentAt ?? null,
    liveAt: live?.at ?? null,
    open,
    periods,
    byAgent: [...byAgent].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, open: n })),
    agents: [...agentStages]
      .map(([name, m]) => ({ name, stages: [...m].map(([stage, count]) => ({ stage, count })) }))
      .sort((a, b) => b.stages.reduce((n, s) => n + s.count, 0) - a.stages.reduce((n, s) => n + s.count, 0) || a.name.localeCompare(b.name)),
    finished: [...finished].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([stage, count]) => ({ stage, count })),
    byStage: [...byStage].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([stage, count]) => ({ stage, count })),
    ticketIds: {
      open: newestFirst(openIds),
      finished: newestFirst(finishedIds),
      byAgentStage: Object.fromEntries(Object.entries(agentStageIds).map(([agent, m]) => [agent, Object.fromEntries(Object.entries(m).map(([stage, ids]) => [stage, newestFirst(ids)]))])),
      periods: periodIds,
    },
  };
}

export interface BomControleDeps {
  loadMailboxes: () => Mailbox[];
  sync: MailboxSync;
  log: EventLog;
  closedStages: string[];
  /** Scheduled "Tickets por agente" report; without it the panel works from the notification events alone. */
  fetchReport?: ReportFetcher;
  /** Service Desk board read through a browser session; the best source, with the report and events as fallback. */
  fetchLive?: WebTicketFetcher;
  now?: () => Date;
  /** Minimum time between two mailbox reads. */
  syncEveryMs?: number;
  /** The report arrives about once a day, so it is looked for far less often. */
  reportEveryMs?: number;
  /** Time between two readings of the board, and how long a reading stays usable after the last success. */
  liveEveryMs?: number;
  liveStaleMs?: number;
  autoCloseDays?: number;
  /** Longest a poll waits for a running sync before answering with what it already has. */
  waitMs?: number;
}

export function createBomControleCollector(deps: BomControleDeps): Collector<BomControleData> {
  const now = deps.now ?? ((): Date => new Date());
  const syncEveryMs = deps.syncEveryMs ?? 60_000;
  const waitMs = deps.waitMs ?? 8_000;
  const reportEveryMs = deps.reportEveryMs ?? 10 * 60_000;
  let lastSyncAt = 0;
  let lastReportAt = 0;
  let report: ReportSnapshot | null = null;
  const liveEveryMs = deps.liveEveryMs ?? 5 * 60_000;
  const liveStaleMs = deps.liveStaleMs ?? 30 * 60_000;
  let lastLiveTry = 0;
  let live: { tickets: WebTicket[]; at: string } | null = null;
  let running: Promise<void> | null = null;
  let failure: string | null = null;
  let mailboxes: Mailbox[] = [];

  const refreshReport = async (): Promise<void> => {
    if (!deps.fetchReport) return;
    try {
      const mail = await deps.fetchReport();
      if (mail && mail.receivedAt.toISOString() !== report?.sentAt) report = parseReport(mail.csv, mail.receivedAt);
    } catch (err) {
      logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'bomcontrole report fetch failed');
    }
  };

  const refreshLive = async (): Promise<void> => {
    if (!deps.fetchLive) return;
    try {
      live = { tickets: await deps.fetchLive(), at: now().toISOString() };
    } catch (err) {
      logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'bomcontrole board read failed');
    }
  };

  const syncAll = async (): Promise<void> => {
    if (now().getTime() - lastLiveTry >= liveEveryMs) {
      lastLiveTry = now().getTime();
      await refreshLive();
    }
    if (now().getTime() - lastReportAt >= reportEveryMs) {
      lastReportAt = now().getTime();
      await refreshReport();
    }
    try {
      mailboxes = deps.loadMailboxes();
      const readable = mailboxes.filter((m) => m.pass);
      if (readable.length === 0) throw new Error('bomcontrole: no mailbox with a password configured');
      const results = await Promise.allSettled(
        readable.map(async (m) => {
          const r = await deps.sync(m, deps.log.cursor(m.email));
          deps.log.add(r.events);
          deps.log.setCursor(m.email, r.cursor);
        }),
      );
      results.forEach((r, i) => {
        if (r.status === 'rejected') {
          logger.warn({ mailbox: readable[i]!.email, error: r.reason instanceof Error ? r.reason.message : String(r.reason) }, 'bomcontrole mailbox sync failed');
        }
      });
      deps.log.save();
      failure = results.every((r) => r.status === 'rejected') ? 'bomcontrole: every mailbox failed to sync' : null;
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
  };

  return {
    id: 'bomcontrole',
    async collect(): Promise<BomControleData> {
      const t = now();
      if (!running && t.getTime() - lastSyncAt >= syncEveryMs) {
        lastSyncAt = t.getTime();
        running = syncAll().finally(() => {
          running = null;
        });
      }
      if (running) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([running, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
        clearTimeout(timer);
      }
      if (failure) throw new Error(failure);
      return buildBomControleData(deps.log.events(), { closedStages: deps.closedStages, mailboxes, now: now(), report, autoCloseDays: deps.autoCloseDays, live: live && now().getTime() - new Date(live.at).getTime() <= liveStaleMs ? live : null });
    },
  };
}
