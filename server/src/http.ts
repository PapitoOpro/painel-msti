import { existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { z } from 'zod';
import { registerAuth, type Mailer } from './auth.js';
import { registerCadastro } from './cadastro/routes.js';
import { DELIVERY_IDS, DELIVERY_STATUSES, type DeliveryId, type DeliveryStatus } from './desempenho/coordStore.js';
import type { CoordView, DesempenhoView, FechamentoPreview, SendResult, TeamView } from './desempenho/service.js';
import { logger } from './logger.js';
import type { NovidadesView } from './novidades/service.js';
import type { Store } from './store.js';
import type { ChatMessage } from './types.js';

export interface ServerDeps {
  store: Store;
  mailer: Mailer;
  canLogin: (email: string) => boolean;
  isAdmin?: (email: string) => boolean;
  /** data/mailboxes.json: enables the admin's team registry (/api/cadastro). */
  cadastroFile?: string;
  sessionSecret: string;
  secureCookie?: boolean;
  webDir?: string;
  messages?: (id: number) => Promise<ChatMessage[]>;
  isSupport?: (email: string) => boolean;
  isManager?: (email: string) => boolean;
  isCoordinator?: (email: string) => boolean;
  isPartner?: (email: string) => boolean;
  /** "Meu desempenho": numbers of the session's own person only (null = not in support); the team only for managers. */
  desempenho?: {
    viewFor(email: string): DesempenhoView | null;
    teamView(email: string): TeamView | null;
    coordView(email: string, month?: string): CoordView | null;
    markDelivery(
      email: string,
      input: { month: string; id: DeliveryId; status: DeliveryStatus; obs: string },
    ): 'ok' | 'forbidden' | 'invalid';
    sendFechamento?(email: string, versao: string): Promise<SendResult>;
    previewFechamento?(email: string): FechamentoPreview | Exclude<SendResult, 'ok' | 'previa_desatualizada'>;
  };
  /** "Novidades TOTVS": TDN releases, for everyone logged in. */
  novidades?: { view(): NovidadesView };
}

const SendBody = z.object({ versao: z.string().min(1).max(64) });
const MonthQuery = z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).optional() });
const DeliveryBody = z.object({
  mes: z.string().regex(/^\d{4}-\d{2}$/),
  entrega: z.enum(DELIVERY_IDS as [DeliveryId, ...DeliveryId[]]),
  status: z.enum(DELIVERY_STATUSES),
  obs: z.string().max(200).default(''),
});

const HEARTBEAT_MS = 15_000;

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: false, trustProxy: true });

  registerAuth(app, {
    canLogin: deps.canLogin,
    sessionSecret: deps.sessionSecret,
    mailer: deps.mailer,
    secureCookie: deps.secureCookie,
    ...(deps.isSupport ? { isSupport: deps.isSupport } : {}),
    ...(deps.isManager ? { isManager: deps.isManager } : {}),
    ...(deps.isCoordinator ? { isCoordinator: deps.isCoordinator } : {}),
    ...(deps.isPartner ? { isPartner: deps.isPartner } : {}),
    ...(deps.isAdmin ? { isAdmin: deps.isAdmin } : {}),
  });

  app.get('/healthz', async () => ({ status: 'ok' }));

  if (deps.cadastroFile) registerCadastro(app, { file: deps.cadastroFile, isAdmin: deps.isAdmin ?? (() => false) });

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
    app.get('/api/desempenho/coordenacao', { preHandler: app.requireSession }, async (req, reply) => {
      void reply.header('cache-control', 'no-store');
      const q = MonthQuery.safeParse(req.query);
      const view = desempenho.coordView(app.sessionEmail(req)!, q.success ? q.data.mes : undefined);
      if (!view) return reply.code(403).send({ error: 'forbidden' });
      return view;
    });
    // Who is marking comes from the session only. A save failure -> logged without the body, 500 save_failed.
    app.put('/api/desempenho/coordenacao/entregas', { preHandler: app.requireSession }, async (req, reply) => {
      void reply.header('cache-control', 'no-store');
      const body = DeliveryBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'invalid_body' });
      let r: ReturnType<NonNullable<typeof desempenho>['markDelivery']>;
      try {
        r = desempenho.markDelivery(app.sessionEmail(req)!, {
          month: body.data.mes,
          id: body.data.entrega,
          status: body.data.status,
          obs: body.data.obs,
        });
      } catch (err) {
        logger.error({ error: err instanceof Error ? err.message : String(err) }, 'desempenho: cannot save delivery mark');
        return reply.code(500).send({ error: 'save_failed' });
      }
      if (r === 'forbidden') return reply.code(403).send({ error: 'forbidden' });
      if (r === 'invalid') return reply.code(400).send({ error: 'invalid_body' });
      return reply.code(204).send();
    });
    // The closing e-mail as it would go now; nothing is sent or recorded.
    app.get('/api/desempenho/coordenacao/fechamento/preview', { preHandler: app.requireSession }, async (req, reply) => {
      void reply.header('cache-control', 'no-store');
      if (!desempenho.previewFechamento) return reply.code(403).send({ error: 'forbidden' });
      const r = desempenho.previewFechamento(app.sessionEmail(req)!);
      if (r === 'forbidden') return reply.code(403).send({ error: 'forbidden' });
      if (typeof r === 'string') return reply.code(409).send({ error: r });
      return r;
    });
    // Sends the closed month to finance; who sends comes from the session only.
    app.post('/api/desempenho/coordenacao/fechamento', { preHandler: app.requireSession }, async (req, reply) => {
      void reply.header('cache-control', 'no-store');
      if (!desempenho.sendFechamento) return reply.code(403).send({ error: 'forbidden' });
      const body = SendBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'invalid_body' });
      let r: SendResult;
      try {
        r = await desempenho.sendFechamento(app.sessionEmail(req)!, body.data.versao);
      } catch (err) {
        logger.error({ error: err instanceof Error ? err.message : String(err) }, 'desempenho: cannot send the closing to finance');
        return reply.code(502).send({ error: 'send_failed' });
      }
      if (r === 'forbidden') return reply.code(403).send({ error: 'forbidden' });
      if (r !== 'ok') return reply.code(409).send({ error: r });
      return reply.code(204).send();
    });
  }

  const novidades = deps.novidades;
  if (novidades) {
    app.get('/api/novidades', { preHandler: app.requireSession }, async (_req, reply) => {
      void reply.header('cache-control', 'no-store');
      return novidades.view();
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
    // The session is checked again before every write: someone removed from the registry stops receiving at once.
    // Ending the response makes the browser reconnect, which then gets 401.
    const stillAllowed = (): boolean => {
      if (app.sessionEmail(req)) return true;
      res.end();
      return false;
    };
    const send = (snap: unknown): void => {
      if (stillAllowed()) res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`);
    };
    send(deps.store.get());
    const unsubscribe = deps.store.subscribe(send);
    const heartbeat = setInterval(() => {
      if (stillAllowed()) res.write(': ping\n\n');
    }, HEARTBEAT_MS);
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
    app.get('/painel/coordenacao', shell);
    app.get('/painel/coordenacao/', shell);
    app.get('/painel/cadastro', shell);
    app.get('/painel/cadastro/', shell);
    app.get('/painel/novidades', shell);
    app.get('/painel/novidades/', shell);
  }

  return app;
}
