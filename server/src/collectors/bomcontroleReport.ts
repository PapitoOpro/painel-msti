import { ImapFlow } from 'imapflow';
import { titleKey } from './bomcontroleEvents.js';

/** One ticket of the scheduled "Tickets por agente" report. Titles and client names are not kept. */
export interface ReportRow {
  key: string;
  agent: string;
  stage: string;
  openedAt: string;
  closedAt?: string;
}

export interface ReportSnapshot {
  /** When the e-mail arrived (the report is generated a few minutes earlier). */
  sentAt: string;
  rows: ReportRow[];
}

export interface MailReport {
  receivedAt: Date;
  /** Attachment text, already decoded. */
  csv: string;
}
export type ReportFetcher = () => Promise<MailReport | null>;

const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo, no DST
const COL = { opened: 0, title: 3, stage: 8, closed: 10 } as const;
const DATE = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/;

function toIso(br: string | undefined): string | undefined {
  const m = DATE.exec(br?.trim() ?? '');
  if (!m) return undefined;
  return new Date(Date.UTC(+m[3]!, +m[2]! - 1, +m[1]!, +m[4]!, +m[5]!, +m[6]!) + SP_OFFSET_MS).toISOString();
}

export function parseReport(csv: string, sentAt: Date): ReportSnapshot {
  const lines = csv.split(/\r?\n/);
  if (!lines[0]?.startsWith('Tickets por agente')) throw new Error('unexpected report format');
  const rows: ReportRow[] = [];
  let agent: string | null = null;
  for (const line of lines.slice(1)) {
    const cols = line.split(';');
    if (cols[0] === 'Agente') {
      agent = cols[2]?.trim() || null;
      continue;
    }
    const openedAt = toIso(cols[COL.opened]);
    if (!openedAt || !agent) continue;
    const closedAt = toIso(cols[COL.closed]);
    rows.push({
      key: titleKey(cols[COL.title] ?? ''),
      agent,
      stage: cols[COL.stage]?.trim() || 'Sem etapa',
      openedAt,
      ...(closedAt ? { closedAt } : {}),
    });
  }
  return { sentAt: sentAt.toISOString(), rows };
}

interface Node {
  part?: string;
  disposition?: string;
  parameters?: Record<string, string>;
  dispositionParameters?: Record<string, string>;
  childNodes?: Node[];
}

function findCsvPart(node: Node): string | null {
  const name = node.dispositionParameters?.filename ?? node.parameters?.name ?? '';
  if (node.disposition === 'attachment' && name.toLowerCase().endsWith('.csv')) return node.part ?? null;
  for (const child of node.childNodes ?? []) {
    const found = findCsvPart(child);
    if (found) return found;
  }
  return null;
}

export interface ReportMailbox {
  host: string;
  port: number;
  user: string;
  pass: string;
}

/** Newest "[BomControle] Tickets" e-mail with a CSV in the panel mailbox. The CSV is latin1. */
export function createMailboxReportFetcher(cfg: ReportMailbox, sender: string, subject = '[BomControle] Tickets'): ReportFetcher {
  return async () => {
    const client = new ImapFlow({ host: cfg.host, port: cfg.port, secure: true, auth: { user: cfg.user, pass: cfg.pass }, logger: false });
    await client.connect();
    try {
      const lock = await client.getMailboxLock('INBOX');
      try {
        const uids = (await client.search({ from: sender, subject }, { uid: true })) || [];
        for (const uid of [...uids].sort((a, b) => b - a).slice(0, 5)) {
          const msg = await client.fetchOne(String(uid), { bodyStructure: true, internalDate: true }, { uid: true });
          if (!msg) continue;
          const part = findCsvPart(msg.bodyStructure as Node);
          if (!part) continue;
          const { content } = await client.download(String(uid), part, { uid: true });
          if (!content) continue;
          const chunks: Buffer[] = [];
          for await (const chunk of content) chunks.push(Buffer.from(chunk));
          return { receivedAt: new Date(msg.internalDate as Date), csv: new TextDecoder('latin1').decode(Buffer.concat(chunks)) };
        }
        return null;
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }
  };
}
