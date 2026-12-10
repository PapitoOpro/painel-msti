import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

export interface Mailer {
  sendCode(to: string, code: string): Promise<void>;
}

export interface AuthOptions {
  /** Whether this e-mail may log in; asked on every request, so removing someone ends their session. Errors count as "no". */
  canLogin: (email: string) => boolean;
  sessionSecret: string;
  mailer: Mailer;
  now?: () => number;
  secureCookie?: boolean;
  /** Whether the e-mail belongs to the support team; errors count as "no". */
  isSupport?: (email: string) => boolean;
  /** Whether the e-mail may see the whole team; errors count as "no". */
  isManager?: (email: string) => boolean;
  /** Whether the e-mail is the support coordinator; errors count as "no". */
  isCoordinator?: (email: string) => boolean;
  /** Whether the e-mail is a partner (sócio); errors count as "no". */
  isPartner?: (email: string) => boolean;
  /** Whether the e-mail manages the team registry; errors count as "no". */
  isAdmin?: (email: string) => boolean;
}

declare module 'fastify' {
  interface FastifyInstance {
    requireSession: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** E-mail of a valid session, or null. */
    sessionEmail: (req: FastifyRequest) => string | null;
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

export function registerAuth(app: FastifyInstance, opts: AuthOptions): { stats(): { buckets: number } } {
  const now = opts.now ?? Date.now;
  const codes = new Map<string, { hash: string; expiresAt: number }>();
  const buckets = new Map<string, Bucket>();

  const sign = (value: string): string => createHmac('sha256', opts.sessionSecret).update(value).digest('base64url');
  const hashCode = (code: string): string => createHash('sha256').update(`${opts.sessionSecret}:${code}`).digest('hex');

  /** Counts one attempt; false once the key went over its limit in the current window. */
  const hit = (key: string, max: number): boolean => {
    const t = now();
    for (const [k, b] of buckets) if (b.resetAt <= t) buckets.delete(k); // sweep expired entries
    const b = buckets.get(key);
    if (!b) {
      buckets.set(key, { count: 1, resetAt: t + WINDOW_MS });
      return true;
    }
    b.count += 1;
    return b.count <= max;
  };

  const safely = (check: ((email: string) => boolean) | undefined, email: string): boolean => {
    try {
      return check?.(email) ?? false;
    } catch {
      return false;
    }
  };

  const allowed = (email: string): boolean => safely(opts.canLogin, email);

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
    if (!email || !exp || Number(exp) <= now() || !allowed(email)) return null;
    return email;
  };

  app.decorate('sessionEmail', sessionEmail);

  app.decorate('requireSession', async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!sessionEmail(req)) await reply.code(401).send({ error: 'unauthorized' });
  });

  // Also the target of the proxy's forward_auth: 200 lets the request through, 401 sends it to the login.
  app.get('/auth/me', async (req, reply) => {
    void reply.header('cache-control', 'no-store');
    const email = sessionEmail(req);
    if (!email) return reply.code(401).send({ error: 'unauthorized' });
    return {
      email,
      admin: safely(opts.isAdmin, email),
      suporte: safely(opts.isSupport, email),
      gestor: safely(opts.isManager, email),
      coordenador: safely(opts.isCoordinator, email),
      socio: safely(opts.isPartner, email),
    };
  });

  app.post('/auth/logout', async (_req, reply) => {
    const secure = opts.secureCookie === false ? '' : '; Secure';
    void reply.header('set-cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
    return reply.code(204).send();
  });

  app.post('/auth/request', async (req, reply) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const email = parsed.data.email.toLowerCase();
    // IP first, so random e-mails from one address never create per-email state.
    if (!hit(`ip:${req.ip}`, MAX_PER_IP)) return reply.code(429).send({ error: 'too_many_attempts' });
    // Same answer for every e-mail (known, unknown, over the limit): nothing reveals who is authorized.
    if (allowed(email) && hit(`req:${email}`, MAX_PER_EMAIL)) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      codes.set(email, { hash: hashCode(code), expiresAt: now() + CODE_TTL_MS });
      // Not awaited: SMTP latency must not differ between authorized and other addresses.
      opts.mailer.sendCode(email, code).catch((err: unknown) => req.log.error({ err }, 'mail send failed'));
    }
    return reply.code(204).send();
  });

  app.post('/auth/verify', async (req, reply) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.code) return reply.code(400).send({ error: 'invalid_request' });
    const email = parsed.data.email.toLowerCase();
    if (!hit(`ip:${req.ip}`, MAX_PER_IP)) return reply.code(429).send({ error: 'too_many_attempts' });
    const known = allowed(email);
    // Over the per-e-mail limit looks exactly like a wrong code (no known/unknown difference).
    if (!known || !hit(`ver:${email}`, MAX_PER_EMAIL)) return reply.code(401).send({ error: 'invalid_code' });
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

  return { stats: () => ({ buckets: buckets.size }) };
}
