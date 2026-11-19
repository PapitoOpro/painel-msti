import type { BomControleData, Collector } from '../types.js';

export interface MailReport {
  receivedAt: Date;
  /** Attachment text, already decoded. */
  csv: string;
}
export type ReportFetcher = () => Promise<MailReport | null>;

const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo, no DST
const CLOSED = 'Fechado';
const COL = { opened: 0, priority: 6, stage: 8 } as const;
const PRIORITY_LABELS: Record<string, string> = { Critica: 'Crítica' };
const PRIORITY_ORDER = ['Crítica', 'Alta', 'Normal', 'Baixa'];

const tally = (m: Map<string, number>): [string, number][] => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const bump = (m: Map<string, number>, k: string): void => void m.set(k, (m.get(k) ?? 0) + 1);

/**
 * Day the report covers, in São Paulo time. The report is generated a few minutes before it is sent, so a
 * 00:00 report covers the previous day and an 11:00 one covers today so far.
 */
function lastDay(sentAt: Date): { br: string; iso: string } {
  const iso = new Date(sentAt.getTime() - SP_OFFSET_MS - 10 * 60_000).toISOString().slice(0, 10);
  const [y, m, d] = iso.split('-');
  return { br: `${d}/${m}/${y}`, iso };
}

/** Parses the "Tickets por agente" scheduled report. Client names and titles are never read into the result. */
export function parseTicketsCsv(csv: string, sentAt: Date): BomControleData {
  const lines = csv.split(/\r?\n/);
  if (!lines[0]?.startsWith('Tickets por agente')) throw new Error('unexpected report format');

  const byAgent = new Map<string, number>();
  const byStage = new Map<string, number>();
  const byPriority = new Map<string, number>();
  const day = lastDay(sentAt);
  let agent: string | null = null;
  let open = 0;
  let openedLastDay = 0;

  for (const line of lines.slice(1)) {
    const cols = line.split(';');
    if (cols[0] === 'Agente') {
      agent = cols[2]?.trim() || null;
      if (agent) byAgent.set(agent, byAgent.get(agent) ?? 0);
      continue;
    }
    if (!/^\d{2}\/\d{2}\/\d{4} /.test(cols[COL.opened] ?? '')) continue;
    if (cols[COL.opened]!.startsWith(day.br)) openedLastDay++;
    const stage = cols[COL.stage]?.trim() ?? '';
    if (stage === CLOSED) continue;
    open++;
    if (agent) bump(byAgent, agent);
    bump(byStage, stage || 'Sem etapa');
    const raw = cols[COL.priority]?.trim() || 'Normal';
    bump(byPriority, PRIORITY_LABELS[raw] ?? raw);
  }

  const rank = (p: string): number => (PRIORITY_ORDER.includes(p) ? PRIORITY_ORDER.indexOf(p) : PRIORITY_ORDER.length);
  return {
    reportAt: sentAt.toISOString(),
    open,
    openedLastDay: { date: day.iso, count: openedLastDay },
    byAgent: tally(byAgent).map(([name, n]) => ({ name, open: n })),
    byStage: [...byStage].sort((a, b) => a[0].localeCompare(b[0])).map(([stage, count]) => ({ stage, count })),
    byPriority: [...byPriority].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([priority, count]) => ({ priority, count })),
  };
}

export function createBomControleCollector(fetchReport: ReportFetcher): Collector<BomControleData> {
  return {
    id: 'bomcontrole',
    async collect(): Promise<BomControleData> {
      const report = await fetchReport();
      if (!report) throw new Error('bomcontrole: no report e-mail found in the mailbox');
      return parseTicketsCsv(report.csv, report.receivedAt);
    },
  };
}
