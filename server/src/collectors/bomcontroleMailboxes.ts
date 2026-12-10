import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const mailboxSchema = z.object({
    email: z
      .string()
      .email()
      .transform((e) => e.toLowerCase()),
    /** Empty password = mailbox listed but not read yet. */
    pass: z.string().default(''),
    /** Name as Bom Controle prints it ("Alterado por: Victor"). */
    name: z.string().min(1),
    /** tecnico: in the support queue. apoio: can transfer tickets but is not counted as an agent. */
    role: z.enum(['tecnico', 'apoio']).default('tecnico'),
    /** In the support team: sees "Meu desempenho" against the support goals. */
    suporte: z.boolean().default(false),
    /** Sees "Desempenho da equipe": every support member's numbers. */
    gestor: z.boolean().default(false),
    /** Coordinates the support team: sees "Minhas metas". */
    coordenador: z.boolean().default(false),
    /** Partner: sees "Coordenação" and marks the coordinator's deliveries. */
    socio: z.boolean().default(false),
    /** Agent name in Wootdesk when it differs from the Bom Controle name. */
    wootdeskName: z.string().min(1).optional(),
  });

const schema = z.array(mailboxSchema);

export type Mailbox = z.infer<typeof mailboxSchema>;

/** Read on every poll, so adding or removing someone is a one-line edit without a restart. */
export function loadMailboxes(path: string): Mailbox[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`bomcontrole: cannot read mailboxes file (${err instanceof Error ? err.message : 'unknown error'})`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`bomcontrole: invalid mailboxes file: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  }
  return parsed.data;
}

/** The support member logged in with this e-mail, or null (not listed or not in support). */
export function supportPerson(mailboxes: Mailbox[], email: string): Mailbox | null {
  const e = email.toLowerCase();
  return mailboxes.find((m) => m.email === e && m.suporte) ?? null;
}

/** Whether this login may see the whole support team's numbers. */
export function isManager(mailboxes: Mailbox[], email: string): boolean {
  const e = email.toLowerCase();
  return mailboxes.some((m) => m.email === e && m.gestor);
}

/** Whether this login is the support coordinator. */
export function isCoordinator(mailboxes: Mailbox[], email: string): boolean {
  const e = email.toLowerCase();
  return mailboxes.some((m) => m.email === e && m.coordenador);
}

/** Whether this login is a partner (sócio). */
export function isPartner(mailboxes: Mailbox[], email: string): boolean {
  const e = email.toLowerCase();
  return mailboxes.some((m) => m.email === e && m.socio);
}
