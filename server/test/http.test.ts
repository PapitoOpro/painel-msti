import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/http.js';
import { Store } from '../src/store.js';
import type { Mailer } from '../src/auth.js';

const EMAIL = 'gestor@mstiautomacao.com.br';
let app: FastifyInstance | undefined;

type Dep = NonNullable<Parameters<typeof buildServer>[0]['desempenho']>;
const dep = (o: Partial<Dep> = {}): Dep => ({ viewFor: () => null, teamView: () => null, coordView: () => null, markDelivery: () => 'forbidden', ...o });

async function setup(extra: Partial<Parameters<typeof buildServer>[0]> = {}): Promise<{ app: FastifyInstance; store: Store; cookie: string }> {
  const store = new Store();
  const sent: string[] = [];
  const mailer: Mailer = { sendCode: async (_to, code) => void sent.push(code) };
  app = buildServer({
    store,
    mailer,
    canLogin: (e) => e === EMAIL,
    sessionSecret: 'x'.repeat(32),
    secureCookie: false,
    ...extra,
  });
  await app.ready();
  await app.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } });
  const res = await app.inject({ method: 'POST', url: '/auth/verify', payload: { email: EMAIL, code: sent[0] } });
  const c = res.cookies[0]!;
  return { app, store, cookie: `${c.name}=${c.value}` };
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('http', () => {
  it('healthz_returns_200_without_auth', async () => {
    const { app } = await setup();
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });

  it('snapshot_requires_session', async () => {
    const { app, cookie } = await setup();
    expect((await app.inject({ method: 'GET', url: '/api/snapshot' })).statusCode).toBe(401);
    const ok = await app.inject({ method: 'GET', url: '/api/snapshot', headers: { cookie } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().wootdesk.status).toBe('down');
  });

  it('stream_requires_session', async () => {
    const { app } = await setup();
    expect((await app.inject({ method: 'GET', url: '/api/stream' })).statusCode).toBe(401);
  });

  it('stream_sends_initial_snapshot_then_updates', async () => {
    const { app, store, cookie } = await setup();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/stream`, { headers: { cookie }, signal: ctrl.signal });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const readUntil = async (n: number): Promise<void> => {
      while ((buf.match(/event: snapshot/g) ?? []).length < n) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value);
      }
    };
    await readUntil(1);
    store.set('wootdesk', { status: 'ok', data: { open: 7, unassigned: 0, firstResponseAvgSec: null, byAgent: [] }, updatedAt: 'now' });
    await readUntil(2);
    ctrl.abort();
    expect(buf).toContain('"open":7');
  });

  it('stream_ends_when_the_person_is_removed', async () => {
    const people = new Set([EMAIL]);
    const { app, store, cookie } = await setup({ canLogin: (e) => people.has(e) });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const res = await fetch(`http://127.0.0.1:${port}/api/stream`, { headers: { cookie } });
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (!buf.includes('event: snapshot')) buf += dec.decode((await reader.read()).value);
    people.delete(EMAIL);
    store.set('wootdesk', { status: 'ok', data: { open: 7, unassigned: 0, firstResponseAvgSec: null, byAgent: [] }, updatedAt: 'now' });
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value);
    }
    expect(buf).not.toContain('"open":7');
  });

  it('close_completes_promptly_even_with_an_open_stream', async () => {
    const { app, cookie } = await setup();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const res = await fetch(`http://127.0.0.1:${port}/api/stream`, { headers: { cookie } });
    const reader = res.body!.getReader();
    await reader.read();
    const started = Date.now();
    await Promise.race([app.close(), new Promise((r) => setTimeout(r, 3000))]);
    expect(Date.now() - started).toBeLessThan(1500);
    reader.cancel().catch(() => undefined);
  });
  it('painel_paths_serve_the_spa_shell', async () => {
    const webDir = mkdtempSync(join(tmpdir(), 'painel-web-'));
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><div id="root"></div>');
    app = buildServer({ store: new Store(), mailer: { sendCode: async () => undefined }, canLogin: (e) => e === EMAIL, sessionSecret: 'x'.repeat(32), webDir });
    await app.ready();
    for (const url of ['/', '/painel', '/painel/', '/painel/desempenho', '/painel/desempenho/', '/painel/equipe', '/painel/equipe/', '/painel/coordenacao', '/painel/coordenacao/', '/painel/cadastro', '/painel/cadastro/']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain('id="root"');
    }
  });

  it('desempenho_requires_session', async () => {
    const { app } = await setup({ desempenho: dep() });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho' })).statusCode).toBe(401);
  });

  it('desempenho_403_for_non_support', async () => {
    const { app, cookie } = await setup({ desempenho: dep() });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho', headers: { cookie } })).statusCode).toBe(403);
  });

  it('desempenho_returns_only_session_person', async () => {
    const asked: string[] = [];
    const view = { person: 'Gestor', month: '2026-12', metrics: [], satisfacaoMedia: null, lockWarning: false, focus: [], toFinish: [] };
    const { app, cookie } = await setup({ desempenho: dep({ viewFor: (e) => (asked.push(e), view) }) });
    const res = await app.inject({ method: 'GET', url: '/api/desempenho?email=outro@mstiautomacao.com.br', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(view);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(asked).toEqual([EMAIL]);
  });

  it('desempenho_404_when_not_configured', async () => {
    const { app, cookie } = await setup();
    expect((await app.inject({ method: 'GET', url: '/api/desempenho', headers: { cookie } })).statusCode).toBe(404);
  });

  it('equipe_requires_session_and_manager', async () => {
    const team = { month: '2026-12', people: [], equipe: null };
    const asked: string[] = [];
    const { app, cookie } = await setup({ desempenho: dep({ teamView: (e) => (asked.push(e), e === EMAIL ? team : null) }) });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho/equipe' })).statusCode).toBe(401);
    const ok = await app.inject({ method: 'GET', url: '/api/desempenho/equipe', headers: { cookie } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual(team);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(asked).toEqual([EMAIL]);
  });

  it('equipe_403_for_non_manager', async () => {
    const { app, cookie } = await setup({ desempenho: dep() });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho/equipe', headers: { cookie } })).statusCode).toBe(403);
  });
  it('coordenacao_requires_session', async () => {
    const { app } = await setup({ desempenho: dep() });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho/coordenacao' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'PUT', url: '/api/desempenho/coordenacao/entregas', payload: {} })).statusCode).toBe(401);
  });

  it('coordenacao_403_when_not_allowed', async () => {
    const { app, cookie } = await setup({ desempenho: dep() });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho/coordenacao', headers: { cookie } })).statusCode).toBe(403);
  });

  it('coordenacao_passes_month_query', async () => {
    const asked: Array<[string, string | undefined]> = [];
    const view = { month: '2026-11' };
    const { app, cookie } = await setup({
      desempenho: dep({ coordView: (e, m) => (asked.push([e, m]), view as never) }),
    });
    const res = await app.inject({ method: 'GET', url: '/api/desempenho/coordenacao?mes=2026-11', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(view);
    expect(res.headers['cache-control']).toBe('no-store');
    await app.inject({ method: 'GET', url: '/api/desempenho/coordenacao', headers: { cookie } });
    expect(asked).toEqual([[EMAIL, '2026-11'], [EMAIL, undefined]]);
  });

  it('put_entregas_uses_session_email_and_returns_204', async () => {
    const calls: unknown[] = [];
    const { app, cookie } = await setup({
      desempenho: dep({ markDelivery: (e, i) => (calls.push([e, i]), 'ok') }),
    });
    const res = await app.inject({
      method: 'PUT', url: '/api/desempenho/coordenacao/entregas', headers: { cookie },
      payload: { mes: '2026-12', entrega: 'relatorio', status: 'cumprida', email: 'outro@x.com' },
    });
    expect(res.statusCode).toBe(204);
    expect(calls).toEqual([[EMAIL, { month: '2026-12', id: 'relatorio', status: 'cumprida', obs: '' }]]);
  });

  it('put_entregas_403_when_forbidden', async () => {
    const { app, cookie } = await setup({ desempenho: dep() });
    const res = await app.inject({
      method: 'PUT', url: '/api/desempenho/coordenacao/entregas', headers: { cookie },
      payload: { mes: '2026-12', entrega: 'relatorio', status: 'cumprida' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('put_entregas_500_save_failed_hides_details', async () => {
    const { app, cookie } = await setup({
      desempenho: dep({ markDelivery: () => { throw new Error('ENOENT C:\srv\data\coordenacao.json'); } }),
    });
    const res = await app.inject({
      method: 'PUT', url: '/api/desempenho/coordenacao/entregas', headers: { cookie },
      payload: { mes: '2026-12', entrega: 'relatorio', status: 'cumprida', obs: 'segredo-obs' },
    });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'save_failed' });
    expect(res.body).not.toContain('segredo-obs');
  });

  it('put_entregas_400_on_bad_body', async () => {
    const { app, cookie } = await setup({ desempenho: dep({ markDelivery: () => 'ok' }) });
    const bad = [
      {}, { mes: '2026-12', entrega: 'x', status: 'cumprida' }, { mes: '2026-12', entrega: 'backlog', status: 'ok' },
      { mes: 'dez', entrega: 'backlog', status: 'cumprida' },
      { mes: '2026-12', entrega: 'backlog', status: 'cumprida', obs: 'a'.repeat(201) },
    ];
    for (const payload of bad) {
      const res = await app.inject({ method: 'PUT', url: '/api/desempenho/coordenacao/entregas', headers: { cookie }, payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it('put_entregas_400_when_service_says_invalid', async () => {
    const { app, cookie } = await setup({ desempenho: dep({ markDelivery: () => 'invalid' }) });
    const res = await app.inject({
      method: 'PUT', url: '/api/desempenho/coordenacao/entregas', headers: { cookie },
      payload: { mes: '2020-01', entrega: 'backlog', status: 'cumprida' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('coordenacao_shell_route_serves_index', async () => {
    const webDir = mkdtempSync(join(tmpdir(), 'painel-web-'));
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><div id="root"></div>');
    app = buildServer({ store: new Store(), mailer: { sendCode: async () => undefined }, canLogin: (e) => e === EMAIL, sessionSecret: 'x'.repeat(32), webDir });
    await app.ready();
    for (const url of ['/painel/coordenacao', '/painel/coordenacao/']) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(200);
    }
  });

  it('fechamento_routes_results_to_status_codes', async () => {
    const calls: [string, string][] = [];
    let result: Awaited<ReturnType<NonNullable<Dep['sendFechamento']>>> = 'ok';
    const { app, cookie } = await setup({
      desempenho: dep({ sendFechamento: async (e, v) => (calls.push([e, v]), result) }),
    });
    const post = () => app.inject({ method: 'POST', url: '/api/desempenho/coordenacao/fechamento', headers: { cookie }, payload: { versao: 'v1' } });
    expect((await app.inject({ method: 'POST', url: '/api/desempenho/coordenacao/fechamento' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/desempenho/coordenacao/fechamento', headers: { cookie } })).statusCode).toBe(400);
    expect((await post()).statusCode).toBe(204);
    expect(calls).toEqual([[EMAIL, 'v1']]);
    result = 'previa_desatualizada';
    expect((await post()).json()).toEqual({ error: 'previa_desatualizada' });
    result = 'forbidden';
    expect((await post()).statusCode).toBe(403);
    result = 'entregas_pendentes';
    const pend = await post();
    expect(pend.statusCode).toBe(409);
    expect(pend.json()).toEqual({ error: 'entregas_pendentes' });
  });

  it('fechamento_preview_routes_results_to_status_codes', async () => {
    type Preview = ReturnType<NonNullable<Dep['previewFechamento']>>;
    let result: Preview = { to: 'fin@x', cc: null, subject: 'S', html: '<p>h</p>', versao: 'v1' };
    const { app, cookie } = await setup({ desempenho: dep({ previewFechamento: () => result }) });
    const get = () => app.inject({ method: 'GET', url: '/api/desempenho/coordenacao/fechamento/preview', headers: { cookie } });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho/coordenacao/fechamento/preview' })).statusCode).toBe(401);
    const ok = await get();
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual(result);
    expect(ok.headers['cache-control']).toBe('no-store');
    result = 'forbidden';
    expect((await get()).statusCode).toBe(403);
    result = 'sem_equipe';
    const r = await get();
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'sem_equipe' });
    const none = await setup({ desempenho: dep() });
    expect((await none.app.inject({ method: 'GET', url: '/api/desempenho/coordenacao/fechamento/preview', headers: { cookie: none.cookie } })).statusCode).toBe(403);
  });

  it('fechamento_send_failure_is_502_without_details', async () => {
    const { app, cookie } = await setup({
      desempenho: dep({ sendFechamento: async () => { throw new Error('smtp 535 senha'); } }),
    });
    const res = await app.inject({ method: 'POST', url: '/api/desempenho/coordenacao/fechamento', headers: { cookie }, payload: { versao: 'v1' } });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: 'send_failed' });
  });

  it('fechamento_403_when_not_wired', async () => {
    const { app, cookie } = await setup({ desempenho: dep() });
    expect((await app.inject({ method: 'POST', url: '/api/desempenho/coordenacao/fechamento', headers: { cookie } })).statusCode).toBe(403);
  });
});
