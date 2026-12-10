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
    canLogin: (e) => e === EMAIL,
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
    expect((await verify(EMAIL, code)).statusCode).toBe(401); // blocked, but answers like a wrong code (no e-mail enumeration)
    clock += 15 * 60_000 + 1;
    await request(EMAIL);
    expect((await verify(EMAIL, sent[1]!.code)).statusCode).toBe(204);
  });

  it('known_email_response_does_not_wait_for_mail_delivery', async () => {
    const hang = Fastify();
    registerAuth(hang, { canLogin: (e) => e === EMAIL, sessionSecret: 'x'.repeat(32), mailer: { sendCode: () => new Promise(() => {}) }, now: () => clock, secureCookie: false });
    await hang.ready();
    const res = await Promise.race([
      hang.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } }),
      new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 500)),
    ]);
    expect(res).not.toBe('timeout');
    expect((res as { statusCode: number }).statusCode).toBe(204);
    await hang.close();
  });

  it('random_unknown_emails_hit_the_ip_limit_and_do_not_grow_memory', async () => {
    const guarded = Fastify();
    const handle = registerAuth(guarded, { canLogin: (e) => e === EMAIL, sessionSecret: 'x'.repeat(32), mailer, now: () => clock, secureCookie: false });
    await guarded.ready();
    const codes: number[] = [];
    for (let i = 0; i < 100; i++) {
      const r = await guarded.inject({ method: 'POST', url: '/auth/request', payload: { email: `x${i}@mstiautomacao.com.br` } });
      codes.push(r.statusCode);
    }
    expect(codes.filter((c) => c === 429).length).toBeGreaterThan(70);
    expect(handle.stats().buckets).toBeLessThanOrEqual(2);
    await guarded.close();
  });

  it('expired_buckets_are_swept', async () => {
    const swept = Fastify();
    const handle = registerAuth(swept, { canLogin: (e) => e === EMAIL, sessionSecret: 'x'.repeat(32), mailer, now: () => clock, secureCookie: false });
    await swept.ready();
    await swept.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } });
    expect(handle.stats().buckets).toBeGreaterThan(0);
    clock += 16 * 60_000;
    await swept.inject({ method: 'POST', url: '/auth/request', payload: { email: 'other@mstiautomacao.com.br' } });
    expect(handle.stats().buckets).toBeLessThanOrEqual(1);
    await swept.close();
  });
  it('me_returns_the_session_email_or_401', async () => {
    expect((await app.inject({ method: 'GET', url: '/auth/me' })).statusCode).toBe(401);
    await request(EMAIL);
    const cookie = (await verify(EMAIL, sent[0]!.code)).cookies[0]!;
    const me = await app.inject({ method: 'GET', url: '/auth/me', cookies: { [cookie.name]: cookie.value } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ email: EMAIL, admin: false, suporte: false, gestor: false, coordenador: false, socio: false });
    expect(me.headers['cache-control']).toBe('no-store');
  });

  it('logout_clears_the_session_cookie', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/logout' });
    expect(res.statusCode).toBe(204);
    const cookie = res.cookies[0]!;
    expect(cookie.name).toBe('painel_session');
    expect(cookie.value).toBe('');
    expect(cookie.maxAge).toBe(0);
  });

  async function meWith(
    isSupport: (email: string) => boolean,
    isManager?: (email: string) => boolean,
    extra: { isCoordinator?: (email: string) => boolean; isPartner?: (email: string) => boolean; isAdmin?: (email: string) => boolean } = {},
  ): Promise<unknown> {
    const other = Fastify();
    let n = 0;
    const codes: string[] = [];
    registerAuth(other, {
      canLogin: (e) => e === EMAIL,
      sessionSecret: 'x'.repeat(32),
      mailer: { sendCode: async (_to, code) => void codes.push(code) },
      secureCookie: false,
      isSupport,
      ...(isManager ? { isManager } : {}),
      ...extra,
    });
    await other.ready();
    await other.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } });
    const c = (await other.inject({ method: 'POST', url: '/auth/verify', payload: { email: EMAIL, code: codes[n++] } })).cookies[0]!;
    const body = (await other.inject({ method: 'GET', url: '/auth/me', cookies: { [c.name]: c.value } })).json();
    await other.close();
    return body;
  }

  it('removed_person_loses_open_session', async () => {
    const people = new Set([EMAIL]);
    const live = Fastify();
    const codes: string[] = [];
    registerAuth(live, { canLogin: (e) => people.has(e), sessionSecret: 'x'.repeat(32), mailer: { sendCode: async (_to, code) => void codes.push(code) }, now: () => clock, secureCookie: false });
    live.get('/protected', { preHandler: live.requireSession }, async () => ({ ok: true }));
    await live.ready();
    await live.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } });
    const c = (await live.inject({ method: 'POST', url: '/auth/verify', payload: { email: EMAIL, code: codes[0] } })).cookies[0]!;
    const cookies = { [c.name]: c.value };
    expect((await live.inject({ method: 'GET', url: '/protected', cookies })).statusCode).toBe(200);
    people.delete(EMAIL);
    expect((await live.inject({ method: 'GET', url: '/protected', cookies })).statusCode).toBe(401);
    expect((await live.inject({ method: 'GET', url: '/auth/me', cookies })).statusCode).toBe(401);
    await live.close();
  });

  it('can_login_error_counts_as_no', async () => {
    const broken = Fastify();
    const mails: string[] = [];
    registerAuth(broken, {
      canLogin: () => {
        throw new Error('file unreadable');
      },
      sessionSecret: 'x'.repeat(32),
      mailer: { sendCode: async (to) => void mails.push(to) },
      now: () => clock,
      secureCookie: false,
    });
    await broken.ready();
    expect((await broken.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } })).statusCode).toBe(204);
    expect(mails).toHaveLength(0);
    await broken.close();
  });

  it('me_reports_admin', async () => {
    expect(await meWith(() => false, undefined, { isAdmin: (e) => e === EMAIL })).toMatchObject({ admin: true });
    expect(await meWith(() => false)).toMatchObject({ admin: false });
  });

  it('auth_me_reports_suporte_true_only_for_support', async () => {
    expect(await meWith((e) => e === EMAIL)).toEqual({ email: EMAIL, admin: false, suporte: true, gestor: false, coordenador: false, socio: false });
    expect(await meWith(() => false)).toEqual({ email: EMAIL, admin: false, suporte: false, gestor: false, coordenador: false, socio: false });
  });

  it('auth_me_suporte_false_when_isSupport_throws', async () => {
    expect(
      await meWith(() => {
        throw new Error('cannot read mailboxes file');
      }),
    ).toEqual({ email: EMAIL, admin: false, suporte: false, gestor: false, coordenador: false, socio: false });
  });

  it('auth_me_reports_gestor_and_survives_errors', async () => {
    expect(await meWith(() => false, (e) => e === EMAIL)).toEqual({ email: EMAIL, admin: false, suporte: false, gestor: true, coordenador: false, socio: false });
    expect(
      await meWith(
        () => false,
        () => {
          throw new Error('cannot read mailboxes file');
        },
      ),
    ).toEqual({ email: EMAIL, admin: false, suporte: false, gestor: false, coordenador: false, socio: false });
  });

  it('me_reports_coordinator_and_partner', async () => {
    expect(await meWith(() => false, undefined, { isCoordinator: () => true, isPartner: () => false })).toEqual({
      email: EMAIL,
      admin: false,
      suporte: false,
      gestor: false,
      coordenador: true,
      socio: false,
    });
    const boom = (): boolean => {
      throw new Error('cannot read mailboxes file');
    };
    expect(await meWith(() => false, undefined, { isCoordinator: boom, isPartner: boom })).toEqual({
      email: EMAIL,
      admin: false,
      suporte: false,
      gestor: false,
      coordenador: false,
      socio: false,
    });
  });
});
