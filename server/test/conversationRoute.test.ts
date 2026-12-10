import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/http.js';
import { Store } from '../src/store.js';
import type { Mailer } from '../src/auth.js';
import { createMessagesFetcher } from '../src/collectors/wootdeskMessages.js';
import type { ChatMessage } from '../src/types.js';
import type { Config } from '../src/config.js';

const EMAIL = 'gestor@mstiautomacao.com.br';
let app: FastifyInstance | undefined;

async function setup(messages: (id: number) => Promise<ChatMessage[]>) {
  const sent: string[] = [];
  const mailer: Mailer = { sendCode: async (_to, code) => void sent.push(code) };
  app = buildServer({ store: new Store(), mailer, canLogin: (e) => e === EMAIL, sessionSecret: 'x'.repeat(32), secureCookie: false, messages });
  await app.ready();
  await app.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } });
  const res = await app.inject({ method: 'POST', url: '/auth/verify', payload: { email: EMAIL, code: sent[0] } });
  const c = res.cookies[0]!;
  return { app, cookie: `${c.name}=${c.value}` };
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('conversation messages route', () => {
  it('requires_session', async () => {
    const { app } = await setup(async () => []);
    expect((await app.inject({ method: 'GET', url: '/api/conversations/5/messages' })).statusCode).toBe(401);
  });

  it('rejects_non_numeric_id', async () => {
    const { app, cookie } = await setup(async () => []);
    const res = await app.inject({ method: 'GET', url: '/api/conversations/abc/messages', headers: { cookie } });
    expect(res.statusCode).toBe(400);
  });

  it('returns_messages_with_no_store_cache_header_and_calls_provider_each_time', async () => {
    let calls = 0;
    const { app, cookie } = await setup(async (id) => {
      calls++;
      return [{ out: false, who: 'Cliente', ts: 1, text: `msg ${id}` }];
    });
    const a = await app.inject({ method: 'GET', url: '/api/conversations/5/messages', headers: { cookie } });
    await app.inject({ method: 'GET', url: '/api/conversations/5/messages', headers: { cookie } });
    expect(a.statusCode).toBe(200);
    expect(a.headers['cache-control']).toBe('no-store');
    expect(a.json()).toEqual([{ out: false, who: 'Cliente', ts: 1, text: 'msg 5' }]);
    expect(calls).toBe(2);
  });

  it('provider_failure_returns_502_without_leaking_details', async () => {
    const { app, cookie } = await setup(async () => {
      throw new Error('wootdesk http 500 secret-detail');
    });
    const res = await app.inject({ method: 'GET', url: '/api/conversations/5/messages', headers: { cookie } });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain('secret-detail');
  });
});

describe('wootdesk messages fetcher', () => {
  const cfg = { wootdesk: { url: 'https://w.test', accountId: '3', token: 'tok' } } as Config;
  const raw = (payload: unknown[]) =>
    (async () => new Response(JSON.stringify({ payload }), { status: 200 })) as unknown as typeof fetch;

  it('maps_keeps_public_messages_only_and_strips_phone_and_attachments', async () => {
    const payload = [
      { id: 1, message_type: 0, private: false, content: 'oi', created_at: 100, sender: { name: 'Cliente A', phone_number: '+5511999990001' }, attachments: [{ data_url: 'https://x/secret.png' }] },
      { id: 2, message_type: 1, private: true, content: 'nota interna', created_at: 101, sender: { name: 'Rildo' } },
      { id: 3, message_type: 2, private: false, content: 'Rildo atribuiu', created_at: 102, sender: null },
      { id: 4, message_type: 1, private: false, content: 'ola', created_at: 103, sender: { name: 'Rildo' } },
      { id: 5, message_type: 0, private: false, content: null, created_at: 104, sender: { name: 'Cliente A' }, attachments: [{ data_url: 'https://x/a.png' }] },
    ];
    const out = await createMessagesFetcher(cfg, raw(payload))(9);
    expect(out).toEqual([
      { out: false, who: 'Cliente A', ts: 100000, text: 'oi' },
      { out: true, who: 'Rildo', ts: 103000, text: 'ola' },
      { out: false, who: 'Cliente A', ts: 104000, text: '[anexo]' },
    ]);
    const s = JSON.stringify(out);
    expect(s).not.toContain('5511999990001');
    expect(s).not.toContain('secret.png');
    expect(s).not.toContain('nota interna');
  });

  it('keeps_last_6_and_truncates_text_to_240', async () => {
    const payload = Array.from({ length: 10 }, (_, i) => ({ id: i, message_type: 0, private: false, content: 'x'.repeat(500), created_at: i, sender: { name: 'C' } }));
    const out = await createMessagesFetcher(cfg, raw(payload))(9);
    expect(out).toHaveLength(6);
    expect(out[0]!.ts).toBe(4000);
    expect(out.every((m) => m.text.length === 240)).toBe(true);
  });

  it('throws_on_http_error', async () => {
    const f = (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch;
    await expect(createMessagesFetcher(cfg, f)(9)).rejects.toThrow(/500/);
  });

  it('sender_name_that_is_a_phone_number_becomes_generic_label', async () => {
    const payload = [{ id: 1, message_type: 0, private: false, content: 'oi', created_at: 1, sender: { name: '+55 11 99999-0001' } }];
    const out = await createMessagesFetcher(cfg, raw(payload))(9);
    expect(out[0]!.who).toBe('Cliente');
    expect(JSON.stringify(out)).not.toContain('99999-0001');
  });
});
