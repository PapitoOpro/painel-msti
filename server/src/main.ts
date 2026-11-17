import { resolve } from 'node:path';
import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { buildServer } from './http.js';
import { createSmtpMailer } from './mailer.js';
import { startScheduler } from './scheduler.js';
import { createWootdeskCollector } from './collectors/wootdesk.js';
import { Store } from './store.js';
import type { Collector } from './types.js';

const config = loadConfig(process.env);
const store = new Store();

// Bom Controle and 3CX collectors are added as they are implemented.
const collectors: Collector<unknown>[] = [createWootdeskCollector(config)];

const scheduler = startScheduler(collectors, store, config.pollIntervalMs);
const app = buildServer({
  store,
  mailer: createSmtpMailer(config.smtp),
  allowedEmails: config.allowedEmails,
  sessionSecret: config.sessionSecret,
  webDir: resolve(process.cwd(), '../web/dist'),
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
