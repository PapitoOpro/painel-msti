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
  /** Fixed administrators: may always log in and manage the team; cannot be removed from the screen. */
  ADMIN_EMAILS: z
    .string()
    .default('painel@mstiautomacao.com.br')
    .transform((v) =>
      v
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    )
    .refine((list) => list.length > 0 && list.every((e) => e.endsWith(COMPANY_DOMAIN)), {
      message: `must be a list of ${COMPANY_DOMAIN} addresses`,
    }),
  /** Who receives the monthly closing sent from the coordination screen. */
  FINANCEIRO_EMAIL: z
    .string()
    .default('financeiro@mstiautomacao.com.br')
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => /^[^\s@]+@[^\s@]+$/.test(v), { message: 'must be an e-mail address' }),
  SLA_LIMIT_MIN: z.coerce.number().positive().default(15),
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
  DATA_DIR: z.string().min(1).default('./data'),
  // A regular Bom Controle user the panel logs in as; without it only the daily report and e-mails are used.
  BOMCONTROLE_AUTOCLOSE_DAYS: z.coerce.number().int().min(0).default(2),
  BOMCONTROLE_USER: z.string().min(1).optional(),
  BOMCONTROLE_PASS: z.string().min(1).optional(),
  CHROME_PATH: z.string().min(1).optional(),
  BROWSER_NO_SANDBOX: z.enum(['1', 'true', '0', 'false']).default('0').transform((v) => v === '1' || v === 'true'),
  BOMCONTROLE_REPORT_SENDER: z.string().min(1).default('app@bomcontrole.net'),
  // Until 19/11 the notifications came from app@bomcontrole.net; since then, from the company's own SMTP.
  BOMCONTROLE_SENDERS: z
    .string()
    .default('bomcontrole@mstiautomacao.com.br,app@bomcontrole.net')
    .transform((v) => v.split(',').map((n) => n.trim().toLowerCase()).filter(Boolean)),
  BOMCONTROLE_CLOSED_STAGES: z
    .string()
    .default('Feito,Pago,Fechado')
    .transform((v) => v.split(',').map((n) => n.trim()).filter(Boolean)),
  // "Meu desempenho": ticket types that are projects (out of the support deadline) and how often numbers refresh.
  DESEMPENHO_PROJECT_TYPES: z
    .string()
    .default('Instalação,Atualização,Reinstalação,Treinamento,Acompanhamento inicial,Reativação,Troca de CNPJ')
    .transform((v) => v.split(',').map((n) => n.trim()).filter(Boolean)),
  DESEMPENHO_REFRESH_MS: z.coerce.number().int().min(60_000).default(600_000),
  // "Novidades TOTVS": a known "Expedição AAAA Food PDV" page on TDN (empty turns the reading off).
  TDN_PAGE_ID: z.string().trim().regex(/^\d{0,15}$/).default('1040997774'),
  TDN_URL: z.string().url().default('https://tdn.totvs.com'),
  TDN_REFRESH_MS: z.coerce.number().int().min(600_000).default(21_600_000),
  NOVIDADES_LINK: z.string().url().default('https://tecnico.mstiautomacao.com.br/painel/novidades'),
});

export interface Config {
  port: number;
  pollIntervalMs: number;
  wootdesk: { url: string; accountId: string; token: string };
  threecx: { url: string; clientId: string; clientSecret: string; countedQueues: string[]; longCallMin: number; ignoreAgents: string[] };
  adminEmails: string[];
  financeEmail: string;
  sla: { limitMin: number; holidays: string[] };
  ignoreAgents: string[];
  sessionSecret: string;
  smtp: { host: string; port: number; user: string; pass: string; from: string };
  /** Server the technicians' mailboxes (data/mailboxes.json) are read from; same host as SMTP unless overridden. */
  imap: { host: string; port: number };
  /** The panel's own mailbox, where Bom Controle e-mails the scheduled report. */
  reportMailbox: { host: string; port: number; user: string; pass: string };
  dataDir: string;
  /** Bom Controle web login and browser settings; null when no login is configured. */
  web: { user: string; pass: string; chromePath?: string; noSandbox: boolean } | null;
  bomcontrole: { senders: string[]; reportSender: string; closedStages: string[]; autoCloseDays: number };
  desempenho: { projectTypes: string[]; refreshMs: number };
  /** TDN releases watched for "Novidades TOTVS"; null when turned off. */
  tdn: { pageId: string; url: string; refreshMs: number; link: string } | null;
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
    adminEmails: e.ADMIN_EMAILS,
    financeEmail: e.FINANCEIRO_EMAIL,
    sla: { limitMin: e.SLA_LIMIT_MIN, holidays: e.HOLIDAYS },
    ignoreAgents: e.IGNORE_AGENTS,
    sessionSecret: e.SESSION_SECRET,
    smtp: { host: e.SMTP_HOST, port: e.SMTP_PORT, user: e.SMTP_USER, pass: e.SMTP_PASS, from: e.SMTP_FROM },
    imap: { host: e.IMAP_HOST ?? e.SMTP_HOST, port: e.IMAP_PORT },
    reportMailbox: { host: e.IMAP_HOST ?? e.SMTP_HOST, port: e.IMAP_PORT, user: e.SMTP_USER, pass: e.SMTP_PASS },
    dataDir: e.DATA_DIR,
    web: e.BOMCONTROLE_USER && e.BOMCONTROLE_PASS ? { user: e.BOMCONTROLE_USER, pass: e.BOMCONTROLE_PASS, ...(e.CHROME_PATH ? { chromePath: e.CHROME_PATH } : {}), noSandbox: e.BROWSER_NO_SANDBOX } : null,
    bomcontrole: { senders: e.BOMCONTROLE_SENDERS, reportSender: e.BOMCONTROLE_REPORT_SENDER, closedStages: e.BOMCONTROLE_CLOSED_STAGES, autoCloseDays: e.BOMCONTROLE_AUTOCLOSE_DAYS },
    desempenho: { projectTypes: e.DESEMPENHO_PROJECT_TYPES, refreshMs: e.DESEMPENHO_REFRESH_MS },
    tdn: e.TDN_PAGE_ID ? { pageId: e.TDN_PAGE_ID, url: e.TDN_URL, refreshMs: e.TDN_REFRESH_MS, link: e.NOVIDADES_LINK } : null,
  };
}
