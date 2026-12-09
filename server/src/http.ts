import { existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { registerAuth, type Mailer } from './auth.js';
import type { DesempenhoView, TeamView } from './desempenho/service.js';
import type { Store } from './store.js';
import type { ChatMessage } from './types.js';

export interface ServerDeps {
  store: Store;
  mailer: Mailer;
  allowedEmails: string[];
  sessionSecret: string;
  secureCookie?: boolean;
  webDir?: string;
  messages?: (id: number) => Promise<ChatMessage[]>;
  isSupport?: (email: string) => boolean;
  isManager?: (email: string) => boolean;
  /** "Meu desempenho": numbers of the session's own person only (null = not in support); the team only for managers. */
  desempenho?: { viewFor(email: string): DesempenhoView | null; teamView(email: string): TeamView | null };
}

const HEARTBEAT_MS = 15_000;

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: false, trustProxy: true });

  registerAuth(app, {
    allowedEmails: deps.allowedEmails,
    sessionSecret: deps.sessionSecret,
    mailer: deps.mailer,
    secureCookie: deps.secureCookie,
    ...(deps.isSupport ? { isSupport: deps.isSupport } : {}),
    ...(deps.isManager ? { isManager: deps.isManager } : {}),
  });

  app.get('/healthz', async () => ({ status: 'ok' }));

  app.get('/api/snapshot', { preHandler: app.requireSession }, async () => deps.store.get());

  const desempenho = deps.desempenho;
  if (desempenho) {
    // The person comes from the session only; nothing in the request can ask for someone else.
    app.get('/api/desempenho', { preHandler: app.requireSession }, async (req, reply) => {
      void reply.header('cache-control', 'no-store');
      const view = desempenho.viewFor(app.sessionEmail(req)!);
      if (!view) return reply.code(403).send({ error: 'forbidden' });
      return view;
    });
    app.get('/api/desempenho/equipe', { preHandler: app.requireSession }, async (req, reply) => {
      void reply.header('cache-control', 'no-store');
      const team = desempenho.teamView(app.sessionEmail(req)!);
      if (!team) return reply.code(403).send({ error: 'forbidden' });
      return team;
    });
  }

  const messages = deps.messages;
  if (messages) {
    app.get<{ Params: { id: string } }>('/api/conversations/:id/messages', { preHandler: app.requireSession }, async (req, reply) => {
      if (!/^\d{1,12}$/.test(req.params.id)) return reply.code(400).send({ error: 'invalid_id' });
      try {
        const out = await messages(Number(req.params.id));
        return await reply.header('cache-control', 'no-store').send(out);
      } catch {
        return reply.code(502).send({ error: 'upstream_unavailable' });
      }
    });
  }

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

  // preClose (not onClose): open SSE sockets would otherwise keep close() waiting forever.
  app.addHook('preClose', async () => {
    for (const res of streams) res.end();
  });

  if (deps.webDir && existsSync(deps.webDir)) {
    void app.register(fastifyStatic, { root: deps.webDir });
    // Rotas do SPA: o painel mora em /painel, a página inicial da área técnica em /.
    const shell = (_req: unknown, reply: { sendFile: (f: string) => unknown }) => reply.sendFile('index.html');
    app.get('/painel', shell);
    app.get('/painel/', shell);
    app.get('/painel/desempenho', shell);
    app.get('/painel/desempenho/', shell);
    app.get('/painel/equipe', shell);
    app.get('/painel/equipe/', shell);
  }

  return app;
}
