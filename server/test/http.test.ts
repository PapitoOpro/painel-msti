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

async function setup(extra: Partial<Parameters<typeof buildServer>[0]> = {}): Promise<{ app: FastifyInstance; store: Store; cookie: string }> {
  const store = new Store();
  const sent: string[] = [];
  const mailer: Mailer = { sendCode: async (_to, code) => void sent.push(code) };
  app = buildServer({
    store,
    mailer,
    allowedEmails: [EMAIL],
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
    app = buildServer({ store: new Store(), mailer: { sendCode: async () => undefined }, allowedEmails: [EMAIL], sessionSecret: 'x'.repeat(32), webDir });
    await app.ready();
    for (const url of ['/', '/painel', '/painel/', '/painel/desempenho', '/painel/desempenho/', '/painel/equipe', '/painel/equipe/']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain('id="root"');
    }
  });

  it('desempenho_requires_session', async () => {
    const { app } = await setup({ desempenho: { viewFor: () => null, teamView: () => null } });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho' })).statusCode).toBe(401);
  });

  it('desempenho_403_for_non_support', async () => {
    const { app, cookie } = await setup({ desempenho: { viewFor: () => null, teamView: () => null } });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho', headers: { cookie } })).statusCode).toBe(403);
  });

  it('desempenho_returns_only_session_person', async () => {
    const asked: string[] = [];
    const view = { person: 'Gestor', month: '2026-12', metrics: [], satisfacaoMedia: null, lockWarning: false, focus: [], toFinish: [] };
    const { app, cookie } = await setup({ desempenho: { viewFor: (e) => (asked.push(e), view), teamView: () => null } });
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
    const { app, cookie } = await setup({ desempenho: { viewFor: () => null, teamView: (e) => (asked.push(e), e === EMAIL ? team : null) } });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho/equipe' })).statusCode).toBe(401);
    const ok = await app.inject({ method: 'GET', url: '/api/desempenho/equipe', headers: { cookie } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual(team);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(asked).toEqual([EMAIL]);
  });

  it('equipe_403_for_non_manager', async () => {
    const { app, cookie } = await setup({ desempenho: { viewFor: () => null, teamView: () => null } });
    expect((await app.inject({ method: 'GET', url: '/api/desempenho/equipe', headers: { cookie } })).statusCode).toBe(403);
  });
});
