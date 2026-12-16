import { join, resolve } from 'node:path';
import { loadConfig } from './config.js';
import { makeLoginRules } from './cadastro/login.js';
import { logger } from './logger.js';
import { buildServer } from './http.js';
import { createSmtpMailer, createSmtpNoticeSender, createSmtpSender } from './mailer.js';
import { startScheduler } from './scheduler.js';
import { createBomControleCollector } from './collectors/bomcontrole.js';
import { EventLog } from './collectors/bomcontroleLog.js';
import { isCoordinator, isManager, isPartner, loadMailboxes, supportPerson } from './collectors/bomcontroleMailboxes.js';
import { createImapSync } from './collectors/bomcontroleMail.js';
import { createMailboxReportFetcher, isAgentReport } from './collectors/bomcontroleReport.js';
import { createWebTicketFetcher, type WebTicketFetcher } from './collectors/bomcontroleWeb.js';
import { CoordStore } from './desempenho/coordStore.js';
import { PrazoStore } from './desempenho/prazoStore.js';
import { isPrazoReport } from './desempenho/prazoCsv.js';
import { ReopenTracker } from './desempenho/reopens.js';
import { createDesempenhoService } from './desempenho/service.js';
import { createWootdeskStats } from './desempenho/wootdeskStats.js';
import { createThreeCxCollector } from './collectors/threecx.js';
import { createWootdeskCollector } from './collectors/wootdesk.js';
import { createMessagesFetcher } from './collectors/wootdeskMessages.js';
import { createNovidadesService } from './novidades/service.js';
import { NovidadesStore } from './novidades/store.js';
import { createTdnClient } from './novidades/tdn.js';
import { Store } from './store.js';
import type { Collector } from './types.js';

const config = loadConfig(process.env);
// Bom Controle has no ticket API (confirmed by their support, 2026-11-17): data comes from its scheduled report
// e-mail (exact, once a day) plus the ticket notification e-mails of the mailboxes in data/mailboxes.json (live).
const store = new Store();

const mailboxesFile = join(config.dataDir, 'mailboxes.json');

const desempenho = createDesempenhoService({
  loadMailboxes: () => loadMailboxes(mailboxesFile),
  // Any Bom Controle report subject (the schedule's name may change): told apart by the CSV header.
  fetchCsv: createMailboxReportFetcher(config.reportMailbox, config.bomcontrole.reportSender, { subject: '[BomControle]', encoding: 'utf-8', accept: isPrazoReport }),
  prazo: new PrazoStore(join(config.dataDir, 'desempenho-chamados.json')),
  reopens: new ReopenTracker(join(config.dataDir, 'desempenho-reaberturas.json')),
  coord: new CoordStore(join(config.dataDir, 'coordenacao.json')),
  woot: createWootdeskStats(config.wootdesk, config.sla.holidays),
  rules: { holidays: config.sla.holidays, projectTypes: config.desempenho.projectTypes },
  closedStages: config.bomcontrole.closedStages,
  staleAfterMs: 3 * config.desempenho.refreshMs,
  fechamento: { to: config.financeEmail, send: createSmtpSender(config.smtp) },
});

const rawBoard = config.web ? createWebTicketFetcher(config.web) : undefined;
// Every board reading also feeds "Meu desempenho" (reopens, carry-over tickets closing).
const boardFetcher: WebTicketFetcher | undefined = rawBoard
  ? Object.assign(
      async () => {
        const tickets = await rawBoard();
        try {
          desempenho.onBoard(tickets);
        } catch (err) {
          logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'desempenho: board update failed');
        }
        return tickets;
      },
      { close: () => rawBoard.close() },
    )
  : undefined;

const collectors: Collector<unknown>[] = [
  createWootdeskCollector(config),
  createThreeCxCollector(config),
  createBomControleCollector({
    loadMailboxes: () => loadMailboxes(mailboxesFile),
    sync: createImapSync(config.imap, config.bomcontrole.senders),
    log: new EventLog(join(config.dataDir, 'bomcontrole-events.json')),
    ...(boardFetcher ? { fetchLive: boardFetcher } : {}),
    fetchReport: createMailboxReportFetcher(config.reportMailbox, config.bomcontrole.reportSender, { accept: isAgentReport }),
    closedStages: config.bomcontrole.closedStages,
    autoCloseDays: config.bomcontrole.autoCloseDays,
  }),
];

// "Novidades TOTVS": TDN releases of the Food PDV, e-mailed to everyone in the registry when new ones show up.
const novidades = config.tdn
  ? createNovidadesService({
      client: createTdnClient(config.tdn.url),
      store: new NovidadesStore(join(config.dataDir, 'novidades-totvs.json')),
      anchorId: config.tdn.pageId,
      recipients: () => loadMailboxes(mailboxesFile).map((m) => m.email),
      send: createSmtpNoticeSender(config.smtp),
      link: config.tdn.link,
    })
  : undefined;
const novidadesTimer = novidades && config.tdn ? setInterval(() => void novidades.refresh(), config.tdn.refreshMs) : undefined;
void novidades?.refresh();

const scheduler = startScheduler(collectors, store, config.pollIntervalMs);
void desempenho.refresh();
const desempenhoTimer = setInterval(() => void desempenho.refresh(), config.desempenho.refreshMs);
const { isAdmin, canLogin } = makeLoginRules(config.adminEmails, () => loadMailboxes(mailboxesFile), (err) =>
  logger.error({ error: err instanceof Error ? err.message : String(err) }, 'cadastro: cannot read mailboxes for login'),
);
const app = buildServer({
  store,
  mailer: createSmtpMailer(config.smtp),
  canLogin,
  isAdmin,
  cadastroFile: mailboxesFile,
  sessionSecret: config.sessionSecret,
  webDir: resolve(process.cwd(), '../web/dist'),
  messages: createMessagesFetcher(config),
  isSupport: (email) => supportPerson(loadMailboxes(mailboxesFile), email) !== null,
  isManager: (email) => isManager(loadMailboxes(mailboxesFile), email),
  isCoordinator: (email) => isCoordinator(loadMailboxes(mailboxesFile), email),
  isPartner: (email) => isPartner(loadMailboxes(mailboxesFile), email),
  desempenho,
  ...(novidades ? { novidades } : {}),
});

const shutdown = async (): Promise<void> => {
  scheduler.stop();
  clearInterval(desempenhoTimer);
  clearInterval(novidadesTimer);
  await boardFetcher?.close();
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

app.listen({ port: config.port, host: '0.0.0.0' }).then(
  () => logger.info({ port: config.port }, 'server listening'),
  (err: unknown) => {
    logger.error({ err }, 'failed to start');
    process.exit(1);
  },
);
