import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

export interface Mailer {
  sendCode(to: string, code: string): Promise<void>;
}

export interface AuthOptions {
  allowedEmails: string[];
  sessionSecret: string;
  mailer: Mailer;
  now?: () => number;
  secureCookie?: boolean;
}

declare module 'fastify' {
  interface FastifyInstance {
    requireSession: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const CODE_TTL_MS = 10 * 60_000;
const SESSION_TTL_MS = 12 * 60 * 60_000;
const WINDOW_MS = 15 * 60_000;
const MAX_PER_EMAIL = 5;
const MAX_PER_IP = 20;
const COOKIE = 'painel_session';

const bodySchema = z.object({ email: z.string().email().max(254), code: z.string().regex(/^\d{6}$/).optional() });

interface Bucket {
  count: number;
  resetAt: number;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function registerAuth(app: FastifyInstance, opts: AuthOptions): void {
  const now = opts.now ?? Date.now;
  const allowed = new Set(opts.allowedEmails.map((e) => e.toLowerCase()));
  const codes = new Map<string, { hash: string; expiresAt: number }>();
  const buckets = new Map<string, Bucket>();

  const sign = (value: string): string => createHmac('sha256', opts.sessionSecret).update(value).digest('base64url');
  const hashCode = (code: string): string => createHash('sha256').update(`${opts.sessionSecret}:${code}`).digest('hex');

  const hit = (key: string, max: number): boolean => {
    const t = now();
    const b = buckets.get(key);
    if (!b || b.resetAt <= t) {
      buckets.set(key, { count: 1, resetAt: t + WINDOW_MS });
      return true;
    }
    b.count += 1;
    return b.count <= max;
  };

  const sessionEmail = (req: FastifyRequest): string | null => {
    const raw = req.headers.cookie
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
    if (!raw) return null;
    const [payload, mac] = raw.split('.');
    if (!payload || !mac || !safeEqual(sign(payload), mac)) return null;
    const [email, exp] = Buffer.from(payload, 'base64url').toString().split('|');
    if (!email || !exp || Number(exp) <= now() || !allowed.has(email)) return null;
    return email;
  };

  app.decorate('requireSession', async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!sessionEmail(req)) await reply.code(401).send({ error: 'unauthorized' });
  });

  app.post('/auth/request', async (req, reply) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const email = parsed.data.email.toLowerCase();
    if (!hit(`req:${email}`, MAX_PER_EMAIL) || !hit(`ip:${req.ip}`, MAX_PER_IP)) {
      return reply.code(429).send({ error: 'too_many_attempts' });
    }
    if (allowed.has(email)) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      codes.set(email, { hash: hashCode(code), expiresAt: now() + CODE_TTL_MS });
      try {
        await opts.mailer.sendCode(email, code);
      } catch (err) {
        req.log.error({ err }, 'mail send failed');
      }
    }
    return reply.code(204).send();
  });

  app.post('/auth/verify', async (req, reply) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.code) return reply.code(400).send({ error: 'invalid_request' });
    const email = parsed.data.email.toLowerCase();
    if (!hit(`ver:${email}`, MAX_PER_EMAIL) || !hit(`ip:${req.ip}`, MAX_PER_IP)) {
      return reply.code(429).send({ error: 'too_many_attempts' });
    }
    const entry = codes.get(email);
    if (!entry || entry.expiresAt <= now() || !safeEqual(entry.hash, hashCode(parsed.data.code))) {
      return reply.code(401).send({ error: 'invalid_code' });
    }
    codes.delete(email);
    const payload = Buffer.from(`${email}|${now() + SESSION_TTL_MS}`).toString('base64url');
    const secure = opts.secureCookie === false ? '' : '; Secure';
    void reply.header(
      'set-cookie',
      `${COOKIE}=${payload}.${sign(payload)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`,
    );
    return reply.code(204).send();
  });
}
