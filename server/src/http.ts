import { existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { registerAuth, type Mailer } from './auth.js';
import type { Store } from './store.js';

export interface ServerDeps {
  store: Store;
  mailer: Mailer;
  allowedEmails: string[];
  sessionSecret: string;
  secureCookie?: boolean;
  webDir?: string;
}

const HEARTBEAT_MS = 15_000;

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: false, trustProxy: true });

  registerAuth(app, {
    allowedEmails: deps.allowedEmails,
    sessionSecret: deps.sessionSecret,
    mailer: deps.mailer,
    secureCookie: deps.secureCookie,
  });

  app.get('/healthz', async () => ({ status: 'ok' }));

  app.get('/api/snapshot', { preHandler: app.requireSession }, async () => deps.store.get());

  const streams = new Set<ServerResponse>();

  app.get('/api/stream', { preHandler: app.requireSession }, (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    streams.add(res);
    const send = (snap: unknown): void => {
      res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`);
    };
    send(deps.store.get());
    const unsubscribe = deps.store.subscribe(send);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      streams.delete(res);
    });
  });

  app.addHook('onClose', async () => {
    for (const res of streams) res.end();
  });

  if (deps.webDir && existsSync(deps.webDir)) {
    void app.register(fastifyStatic, { root: deps.webDir });
  }

  return app;
}
