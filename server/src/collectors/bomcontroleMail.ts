import { ImapFlow } from 'imapflow';
import type { Config } from '../config.js';
import type { MailReport, ReportFetcher } from './bomcontrole.js';

const SENDER = 'app@bomcontrole.net';
const SUBJECT = '[BomControle] Tickets';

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

/** Reads the newest "[BomControle] Tickets" e-mail from the panel mailbox. The CSV is latin1. */
export function createMailboxReportFetcher(cfg: Config['imap']): ReportFetcher {
  return async (): Promise<MailReport | null> => {
    const client = new ImapFlow({
      host: cfg.host,
      port: cfg.port,
      secure: true,
      auth: { user: cfg.user, pass: cfg.pass },
      logger: false,
    });
    await client.connect();
    try {
      const lock = await client.getMailboxLock('INBOX');
      try {
        const uids = (await client.search({ from: SENDER, subject: SUBJECT }, { uid: true })) || [];
        // newest first: take the latest that actually carries the csv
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
