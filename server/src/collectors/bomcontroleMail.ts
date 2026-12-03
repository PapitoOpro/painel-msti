import { ImapFlow } from 'imapflow';
import type { MailboxSync } from './bomcontrole.js';
import { parseTicketMail, type TicketEvent } from './bomcontroleEvents.js';

interface Node {
  part?: string;
  type?: string;
  childNodes?: Node[];
}

function findHtmlPart(node: Node): string | null {
  if (node.type === 'text/html') return node.part ?? '1';
  for (const child of node.childNodes ?? []) {
    const found = findHtmlPart(child);
    if (found) return found;
  }
  return null;
}

const PARSER_VERSION = 3;

/** Reads, incrementally (UID cursor), the ticket notifications one mailbox received from Bom Controle. */
export function createImapSync(cfg: { host: string; port: number }, senders: string[]): MailboxSync {
  return async (mailbox, cursor) => {
    const client = new ImapFlow({
      host: cfg.host,
      port: cfg.port,
      secure: true,
      auth: { user: mailbox.email, pass: mailbox.pass },
      logger: false,
    });
    await client.connect();
    try {
      const lock = await client.getMailboxLock('INBOX');
      try {
        const box = client.mailbox;
        // Sender list and parser version are part of the cursor identity: changing either re-reads the mailbox from the start.
        const uidValidity = `${box && typeof box === 'object' ? box.uidValidity : 0}|${senders.join(',')}|p${PARSER_VERSION}`;
        const from = cursor && cursor.uidValidity === uidValidity ? cursor.lastUid : 0;
        // "N:*" always matches the newest message, even when it is older than N.
        const found = (await client.search({ or: senders.map((from) => ({ from })), uid: `${from + 1}:*` }, { uid: true })) || [];
        const uids = found.filter((u) => u > from).sort((a, b) => a - b);
        const events: TicketEvent[] = [];
        for (const uid of uids) {
          const msg = await client.fetchOne(String(uid), { envelope: true, bodyStructure: true }, { uid: true });
          if (!msg || !msg.envelope) continue;
          const part = msg.bodyStructure ? findHtmlPart(msg.bodyStructure as Node) : null;
          let html = '';
          if (part) {
            const { content } = await client.download(String(uid), part, { uid: true });
            const chunks: Buffer[] = [];
            if (content) for await (const chunk of content) chunks.push(Buffer.from(chunk));
            html = Buffer.concat(chunks).toString('utf8');
          }
          const env = msg.envelope;
          const event = parseTicketMail({
            messageId: env.messageId ?? `${mailbox.email}:${uidValidity}:${uid}`,
            date: env.date ? new Date(env.date) : new Date(),
            subject: env.subject ?? '',
            to: (env.to ?? []).map((a) => a.address ?? '').filter(Boolean),
            html,
          });
          if (event) events.push(event);
        }
        return { events, cursor: { uidValidity, lastUid: uids.length ? uids[uids.length - 1]! : from } };
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }
  };
}
