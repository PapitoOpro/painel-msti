import { beforeEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerAuth, type Mailer } from '../src/auth.js';

const EMAIL = 'gestor@mstiautomacao.com.br';
let app: FastifyInstance;
let sent: { to: string; code: string }[];
let clock: number;

const mailer: Mailer = {
  async sendCode(to, code) {
    sent.push({ to, code });
  },
};

beforeEach(async () => {
  sent = [];
  clock = Date.parse('2026-11-17T12:00:00Z');
  app = Fastify();
  registerAuth(app, {
    allowedEmails: [EMAIL],
    sessionSecret: 'x'.repeat(32),
    mailer,
    now: () => clock,
    secureCookie: false,
  });
  app.get('/protected', { preHandler: app.requireSession }, async () => ({ ok: true }));
  await app.ready();
});

const request = (email: string) => app.inject({ method: 'POST', url: '/auth/request', payload: { email } });
const verify = (email: string, code: string) =>
  app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code } });

describe('auth', () => {
  it('unknown_email_gets_204_and_no_mail', async () => {
    const res = await request('intruso@gmail.com');
    expect(res.statusCode).toBe(204);
    expect(sent).toHaveLength(0);
  });

  it('valid_code_creates_session', async () => {
    expect((await request(EMAIL)).statusCode).toBe(204);
    expect(sent[0]?.to).toBe(EMAIL);
    const res = await verify(EMAIL, sent[0]!.code);
    expect(res.statusCode).toBe(204);
    const cookie = res.cookies[0]!;
    expect(cookie.httpOnly).toBe(true);
    const ok = await app.inject({ method: 'GET', url: '/protected', cookies: { [cookie.name]: cookie.value } });
    expect(ok.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/protected' })).statusCode).toBe(401);
  });

  it('wrong_code_rejected', async () => {
    await request(EMAIL);
    expect((await verify(EMAIL, '000000')).statusCode).toBe(401);
  });

  it('expired_code_rejected_after_10min', async () => {
    await request(EMAIL);
    clock += 10 * 60_000 + 1;
    expect((await verify(EMAIL, sent[0]!.code)).statusCode).toBe(401);
  });

  it('code_cannot_be_reused', async () => {
    await request(EMAIL);
    const code = sent[0]!.code;
    expect((await verify(EMAIL, code)).statusCode).toBe(204);
    expect((await verify(EMAIL, code)).statusCode).toBe(401);
  });

  it('rate_limit_blocks_after_5_attempts_per_15min', async () => {
    await request(EMAIL);
    const code = sent[0]!.code;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await verify(EMAIL, wrong)).statusCode).toBe(401);
    expect((await verify(EMAIL, code)).statusCode).toBe(429);
    clock += 15 * 60_000 + 1;
    await request(EMAIL);
    expect((await verify(EMAIL, sent[1]!.code)).statusCode).toBe(204);
  });
});
