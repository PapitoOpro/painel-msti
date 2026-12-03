import { createHash } from 'node:crypto';

export type TicketEventKind = 'created' | 'changed' | 'comment' | 'status';

/** Structural facts only: titles, client names and comment text are never kept. */
export interface TicketEvent {
  /** Message-ID, used to de-duplicate the copies that reach several mailboxes. */
  id: string;
  at: string;
  ticket: number;
  /** Hash of the normalised title: lets an event be matched to a report row without keeping the title. */
  key: string;
  kind: TicketEventKind;
  /** New stage ("Etapa alterado de X para Y"). */
  stage?: string;
  /** New agent ("Agente alterado de X para Y"). */
  agent?: string;
  /** Recipients of the notification, lower-cased. */
  to: string[];
}

export interface RawTicketMail {
  messageId: string;
  date: Date;
  subject: string;
  to: string[];
  html: string;
}

const KINDS: Record<string, TicketEventKind> = {
  'Ticket Criado': 'created',
  'Ticket Alterado': 'changed',
  'Comentário Adicionado': 'comment',
  'Status Alterado': 'status',
};

const SUBJECT = /^#SDK-(\d+)\s+([\s\S]*)\(([^()]+)\)\s*$/;

/** Same title in the e-mail subject and in the report must give the same key. */
export function titleKey(title: string): string {
  const norm = title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return createHash('sha1').update(norm).digest('hex').slice(0, 12);
}
// What may follow a changed value in the flattened body text.
const END = '(?=\\s+Seguidor\\s|\\s+Agente alterado|\\s+Etapa alterado|\\s+Desenvolvido por|$)';
const STAGE = /Etapa alterado de\s+(?:.*?\s+)?para\s+(.+)$/;
const AGENT = new RegExp(`Agente alterado de\\s+(?:.*?\\s+)?para\\s+(.+?)${END}`);

/** Stages Bom Controle uses. Anything else falls back to its first word. */
export const DEFAULT_STAGES = ['Aguardando Resp Cliente', 'Fazendo', 'Fazer', 'Parado', 'Feito', 'Pago', 'Fechado'];

/** The text after "para" runs on into follower notices or comment text, so only a known stage name is taken from it. */
function pickStage(rest: string | undefined, stages: string[]): string | undefined {
  const text = rest?.trim();
  if (!text) return undefined;
  const lower = text.toLowerCase();
  const known = [...stages].sort((a, b) => b.length - a.length).find((s) => lower === s.toLowerCase() || lower.startsWith(`${s.toLowerCase()} `));
  return known ?? text.split(' ')[0];
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Returns null for anything that is not a ticket notification (newsletters, tests, ...). */
export function parseTicketMail(mail: RawTicketMail, stages: string[] = DEFAULT_STAGES): TicketEvent | null {
  const m = SUBJECT.exec(mail.subject.replace(/\s+/g, ' ').trim());
  const kind = m ? KINDS[m[3]!.trim()] : undefined;
  if (!m || !kind) return null;
  const text = htmlToText(mail.html);
  const stage = pickStage(STAGE.exec(text)?.[1], stages);
  const agent = AGENT.exec(text)?.[1]?.trim();
  return {
    id: mail.messageId,
    at: mail.date.toISOString(),
    ticket: Number(m[1]),
    key: titleKey(m[2]!),
    kind,
    ...(stage ? { stage } : {}),
    ...(agent ? { agent } : {}),
    to: mail.to.map((a) => a.toLowerCase()),
  };
}
