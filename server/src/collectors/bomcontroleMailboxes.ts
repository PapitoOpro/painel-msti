import { readFileSync } from 'node:fs';
import { z } from 'zod';

const schema = z.array(
  z.object({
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
  }),
);

export type Mailbox = z.infer<typeof schema>[number];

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
