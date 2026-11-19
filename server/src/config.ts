import { z } from 'zod';

const COMPANY_DOMAIN = '@mstiautomacao.com.br';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8080),
  POLL_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
  WOOTDESK_URL: z.string().url(),
  WOOTDESK_ACCOUNT_ID: z.string().min(1),
  WOOTDESK_TOKEN: z.string().min(1),
  THREECX_URL: z.string().url(),
  THREECX_CLIENT_ID: z.string().min(1),
  THREECX_CLIENT_SECRET: z.string().min(1),
  THREECX_IGNORE_AGENTS: z
    .string()
    .default('Telepol Manutenção')
    .transform((v) => v.split(',').map((n) => n.trim()).filter(Boolean)),
  THREECX_LONG_CALL_MIN: z.coerce.number().positive().default(15),
  THREECX_COUNTED_QUEUES: z
    .string()
    .default('8000')
    .transform((v) => v.split(',').map((n) => n.trim()).filter(Boolean)),
  ALLOWED_EMAILS: z
    .string()
    .min(1)
    .transform((v) =>
      v
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    )
    .refine((list) => list.length > 0 && list.every((e) => e.endsWith(COMPANY_DOMAIN)), {
      message: `must be a list of ${COMPANY_DOMAIN} addresses`,
    }),
  SLA_LIMIT_MIN: z.coerce.number().positive().default(10),
  HOLIDAYS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((d) => d.trim()).filter(Boolean))
    .refine((l) => l.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), { message: 'must be YYYY-MM-DD dates' }),
  IGNORE_AGENTS: z
    .string()
    .default('Agente TV')
    .transform((v) => v.split(',').map((n) => n.trim()).filter(Boolean)),
  SESSION_SECRET: z.string().min(32),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  SMTP_USER: z.string().min(1),
  SMTP_PASS: z.string().min(1),
  SMTP_FROM: z.string().min(1),
  IMAP_HOST: z.string().min(1).optional(),
  IMAP_PORT: z.coerce.number().int().positive().default(993),
});

export interface Config {
  port: number;
  pollIntervalMs: number;
  wootdesk: { url: string; accountId: string; token: string };
  threecx: { url: string; clientId: string; clientSecret: string; countedQueues: string[]; longCallMin: number; ignoreAgents: string[] };
  allowedEmails: string[];
  sla: { limitMin: number; holidays: string[] };
  ignoreAgents: string[];
  sessionSecret: string;
  smtp: { host: string; port: number; user: string; pass: string; from: string };
  /** Same mailbox as the SMTP sender unless overridden: the panel reads the Bom Controle report from it. */
  imap: { host: string; port: number; user: string; pass: string };
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid configuration: ${names}`);
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    pollIntervalMs: e.POLL_INTERVAL_MS,
    wootdesk: { url: e.WOOTDESK_URL, accountId: e.WOOTDESK_ACCOUNT_ID, token: e.WOOTDESK_TOKEN },
    threecx: { url: e.THREECX_URL, clientId: e.THREECX_CLIENT_ID, clientSecret: e.THREECX_CLIENT_SECRET, countedQueues: e.THREECX_COUNTED_QUEUES, longCallMin: e.THREECX_LONG_CALL_MIN, ignoreAgents: e.THREECX_IGNORE_AGENTS },
    allowedEmails: e.ALLOWED_EMAILS,
    sla: { limitMin: e.SLA_LIMIT_MIN, holidays: e.HOLIDAYS },
    ignoreAgents: e.IGNORE_AGENTS,
    sessionSecret: e.SESSION_SECRET,
    smtp: { host: e.SMTP_HOST, port: e.SMTP_PORT, user: e.SMTP_USER, pass: e.SMTP_PASS, from: e.SMTP_FROM },
    imap: { host: e.IMAP_HOST ?? e.SMTP_HOST, port: e.IMAP_PORT, user: e.SMTP_USER, pass: e.SMTP_PASS },
  };
}
