import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/http.js';
import { Store } from '../src/store.js';

const ADMIN = 'painel@mstiautomacao.com.br';
const TECH = 'victor@mstiautomacao.com.br';
let app: FastifyInstance | undefined;

const person = { name: 'Novo', role: 'tecnico', suporte: false, gestor: false, coordenador: false, socio: false };

function file(content: unknown): string {
  const p = join(mkdtempSync(join(tmpdir(), 'cadr-')), 'mailboxes.json');
  writeFileSync(p, typeof content === 'string' ? content : JSON.stringify(content));
  return p;
}

async function login(as: string, content: unknown = [{ email: TECH, name: 'Victor', pass: 'segredo-caixa', suporte: true }]) {
  const sent: string[] = [];
  app = buildServer({
    store: new Store(),
    mailer: { sendCode: async (_to, code) => void sent.push(code) },
    canLogin: () => true,
    isAdmin: (e) => e === ADMIN,
    sessionSecret: 'x'.repeat(32),
    secureCookie: false,
    cadastroFile: file(content),
  });
  await app.ready();
  await app.inject({ method: 'POST', url: '/auth/request', payload: { email: as } });
  const c = (await app.inject({ method: 'POST', url: '/auth/verify', payload: { email: as, code: sent[0] } })).cookies[0]!;
  const headers = { cookie: `${c.name}=${c.value}` };
  return {
    app,
    call: (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
      app!.inject({ method, url, headers, ...(payload === undefined ? {} : { payload: payload as object }) }),
  };
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('cadastro routes', () => {
  it('requires_session', async () => {
    const { app } = await login(ADMIN);
    expect((await app.inject({ method: 'GET', url: '/api/cadastro' })).statusCode).toBe(401);
  });

  it('non_admin_gets_403_on_every_route', async () => {
    const { call } = await login(TECH);
    const enc = encodeURIComponent(TECH);
    expect((await call('GET', '/api/cadastro')).statusCode).toBe(403);
    expect((await call('POST', '/api/cadastro', { email: 'x@mstiautomacao.com.br', ...person })).statusCode).toBe(403);
    expect((await call('PUT', `/api/cadastro/${enc}`, person)).statusCode).toBe(403);
    expect((await call('DELETE', `/api/cadastro/${enc}`)).statusCode).toBe(403);
  });

  it('get_never_returns_password', async () => {
    const { call } = await login(ADMIN);
    const res = await call('GET', '/api/cadastro');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).not.toContain('segredo-caixa');
    expect(res.json()[0]).toMatchObject({ email: TECH, temSenha: true });
  });

  it('post_rejects_other_domain_and_admin_email', async () => {
    const { call } = await login(ADMIN);
    expect((await call('POST', '/api/cadastro', { email: 'x@gmail.com', ...person })).statusCode).toBe(400);
    const res = await call('POST', '/api/cadastro', { email: 'PAINEL@mstiautomacao.com.br', ...person });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'admin_reserved' });
  });

  it('post_duplicate_is_409_exists', async () => {
    const { call } = await login(ADMIN);
    const res = await call('POST', '/api/cadastro', { email: 'Victor@mstiautomacao.com.br', ...person });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'exists' });
  });

  it('post_then_put_then_delete_round_trip', async () => {
    const { call } = await login(ADMIN);
    expect((await call('POST', '/api/cadastro', { email: 'novo@mstiautomacao.com.br', ...person, pass: 'p' })).statusCode).toBe(201);
    const url = `/api/cadastro/${encodeURIComponent('novo@mstiautomacao.com.br')}`;
    expect((await call('PUT', url, { ...person, gestor: true })).statusCode).toBe(204);
    const after = (await call('GET', '/api/cadastro')).json() as { email: string; gestor: boolean; temSenha: boolean }[];
    expect(after.find((p) => p.email === 'novo@mstiautomacao.com.br')).toMatchObject({ gestor: true, temSenha: true });
    expect((await call('DELETE', url)).statusCode).toBe(204);
    const gone = (await call('GET', '/api/cadastro')).json() as { email: string }[];
    expect(gone.some((p) => p.email === 'novo@mstiautomacao.com.br')).toBe(false);
  });

  it('put_unknown_email_is_404', async () => {
    const { call } = await login(ADMIN);
    expect((await call('PUT', `/api/cadastro/${encodeURIComponent('ninguem@mstiautomacao.com.br')}`, person)).statusCode).toBe(404);
    expect((await call('DELETE', `/api/cadastro/${encodeURIComponent('ninguem@mstiautomacao.com.br')}`)).statusCode).toBe(404);
  });

  it('put_invalid_email_param_is_400', async () => {
    const { call } = await login(ADMIN);
    expect((await call('PUT', '/api/cadastro/nao-e-email', person)).statusCode).toBe(400);
    expect((await call('PUT', `/api/cadastro/${encodeURIComponent(TECH)}`, { ...person, name: '' })).statusCode).toBe(400);
  });

  it('broken_file_get_is_500_load_failed', async () => {
    const { call } = await login(ADMIN, '{ quebrado');
    const res = await call('GET', '/api/cadastro');
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'load_failed' });
  });

});
