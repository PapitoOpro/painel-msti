import { resolve } from 'node:path';
import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { buildServer } from './http.js';
import { createSmtpMailer } from './mailer.js';
import { startScheduler } from './scheduler.js';
import { createBomControleCollector } from './collectors/bomcontrole.js';
import { createMailboxReportFetcher } from './collectors/bomcontroleMail.js';
import { createThreeCxCollector } from './collectors/threecx.js';
import { createWootdeskCollector } from './collectors/wootdesk.js';
import { createMessagesFetcher } from './collectors/wootdeskMessages.js';
import { Store } from './store.js';
import type { Collector } from './types.js';

const config = loadConfig(process.env);
// Bom Controle has no ticket API (confirmed by their support, 2026-11-17): data comes from its scheduled report e-mail.
const store = new Store();

const collectors: Collector<unknown>[] = [
  createWootdeskCollector(config),
  createThreeCxCollector(config),
  createBomControleCollector(createMailboxReportFetcher(config.imap)),
];

const scheduler = startScheduler(collectors, store, config.pollIntervalMs);
const app = buildServer({
  store,
  mailer: createSmtpMailer(config.smtp),
  allowedEmails: config.allowedEmails,
  sessionSecret: config.sessionSecret,
  webDir: resolve(process.cwd(), '../web/dist'),
  messages: createMessagesFetcher(config),
});

const shutdown = async (): Promise<void> => {
  scheduler.stop();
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
