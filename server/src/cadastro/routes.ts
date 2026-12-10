import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { logger } from '../logger.js';
import { addPerson, listPeople, removePerson, updatePerson, type PessoaInput } from './store.js';

const COMPANY_DOMAIN = '@mstiautomacao.com.br';

const Email = z
  .string()
  .max(254)
  .email()
  .transform((e) => e.toLowerCase())
  .refine((e) => e.endsWith(COMPANY_DOMAIN));

const Person = z.object({
  name: z.string().trim().min(1).max(80),
  role: z.enum(['tecnico', 'apoio']),
  suporte: z.boolean().default(false),
  gestor: z.boolean().default(false),
  coordenador: z.boolean().default(false),
  socio: z.boolean().default(false),
  wootdeskName: z.string().trim().max(80).optional(),
  pass: z.string().max(200).optional(),
  limparSenha: z.boolean().optional(),
});
const NewPerson = Person.extend({ email: Email });

export interface CadastroOptions {
  file: string;
  isAdmin: (email: string) => boolean;
}

/** Names of the fields sent, for the audit log; the password shows up only as the word "pass". */
const fieldsOf = (input: PessoaInput): string[] =>
  Object.entries(input)
    .filter(([k, v]) => v !== undefined && !(k === 'pass' && v === ''))
    .map(([k]) => k);

/** Team registry for the fixed administrator: who logs in, their roles and mailbox password (write-only). */
export function registerCadastro(app: FastifyInstance, opts: CadastroOptions): void {
  const admin = async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    void reply.header('cache-control', 'no-store');
    const email = app.sessionEmail(req);
    if (!email) return void (await reply.code(401).send({ error: 'unauthorized' }));
    let ok = false;
    try {
      ok = opts.isAdmin(email);
    } catch {
      ok = false;
    }
    if (!ok) await reply.code(403).send({ error: 'forbidden' });
  };

  const saveFailed = (reply: FastifyReply, err: unknown) => {
    logger.error({ error: err instanceof Error ? err.message : String(err) }, 'cadastro: cannot save');
    return reply.code(500).send({ error: 'save_failed' });
  };
  const audit = (req: FastifyRequest, action: string, target: string, fields: string[] = []) =>
    logger.info({ by: app.sessionEmail(req), action, target, fields }, 'cadastro: changed');

  app.get('/api/cadastro', { preHandler: admin }, async (_req, reply) => {
    try {
      return listPeople(opts.file);
    } catch (err) {
      logger.error({ error: err instanceof Error ? err.message : String(err) }, 'cadastro: cannot load');
      return reply.code(500).send({ error: 'load_failed' });
    }
  });

  app.post('/api/cadastro', { preHandler: admin }, async (req, reply) => {
    const body = NewPerson.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'invalid_body' });
    const { email, ...input } = body.data;
    if (opts.isAdmin(email)) return reply.code(409).send({ error: 'admin_reserved' });
    let r: 'ok' | 'exists';
    try {
      r = addPerson(opts.file, email, input);
    } catch (err) {
      return saveFailed(reply, err);
    }
    if (r === 'exists') return reply.code(409).send({ error: 'exists' });
    audit(req, 'add', email, fieldsOf(input));
    return reply.code(201).send();
  });

  app.put<{ Params: { email: string } }>('/api/cadastro/:email', { preHandler: admin }, async (req, reply) => {
    const email = Email.safeParse(req.params.email);
    const body = Person.safeParse(req.body);
    if (!email.success || !body.success) return reply.code(400).send({ error: 'invalid_body' });
    let r: 'ok' | 'not_found';
    try {
      r = updatePerson(opts.file, email.data, body.data);
    } catch (err) {
      return saveFailed(reply, err);
    }
    if (r === 'not_found') return reply.code(404).send({ error: 'not_found' });
    audit(req, 'update', email.data, fieldsOf(body.data));
    return reply.code(204).send();
  });

  app.delete<{ Params: { email: string } }>('/api/cadastro/:email', { preHandler: admin }, async (req, reply) => {
    const email = Email.safeParse(req.params.email);
    if (!email.success) return reply.code(400).send({ error: 'invalid_body' });
    let r: 'ok' | 'not_found';
    try {
      r = removePerson(opts.file, email.data);
    } catch (err) {
      return saveFailed(reply, err);
    }
    if (r === 'not_found') return reply.code(404).send({ error: 'not_found' });
    audit(req, 'remove', email.data);
    return reply.code(204).send();
  });
}
