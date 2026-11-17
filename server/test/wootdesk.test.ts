import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createWootdeskCollector } from '../src/collectors/wootdesk.js';
import type { Config } from '../src/config.js';

const fx = (n: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/wootdesk_${n}.json`, import.meta.url), 'utf8'));
const cfg = { wootdesk: { url: 'https://w.test', accountId: '3', token: 'tok' } } as Config;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function router(overrides: Partial<Record<string, Response>> = {}): { fetchFn: typeof fetch; calls: string[]; headers: Headers[] } {
  const calls: string[] = [];
  const headers: Headers[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    headers.push(new Headers(init?.headers));
    if (url.includes('/conversations/meta')) return overrides.meta ?? json(fx('conversations_meta_open'));
    if (url.includes('/reports/summary')) return overrides.summary ?? json(fx('reports_summary'));
    if (url.includes('/conversations?') && url.includes('page=1')) return overrides.list ?? json(fx('conversations_open_page1'));
    if (url.includes('/conversations?')) return json({ data: { meta: {}, payload: [] } });
    return json({}, 404);
  }) as typeof fetch;
  return { fetchFn, calls, headers };
}

describe('wootdesk collector', () => {
  it('maps_fixture_to_WootdeskData', async () => {
    const { fetchFn } = router();
    const data = await createWootdeskCollector(cfg, fetchFn).collect();
    expect(data).toEqual({
      open: 43,
      unassigned: 9,
      firstResponseAvgSec: 13178.689075630253,
      byAgent: [
        { name: 'Rodrigo Rodrigues', open: 12 },
        { name: 'Rildo', open: 11 },
        { name: 'Rafael', open: 4 },
        { name: 'Thiago', open: 3 },
        { name: 'Gabriela', open: 2 },
        { name: 'Victor', open: 1 },
      ],
    });
  });

  it('sends_token_header_and_account_id', async () => {
    const { fetchFn, calls, headers } = router();
    await createWootdeskCollector(cfg, fetchFn).collect();
    expect(calls.every((u) => u.startsWith('https://w.test/api/v'))).toBe(true);
    expect(calls.some((u) => u.includes('/accounts/3/'))).toBe(true);
    expect(headers.every((h) => h.get('api_access_token') === 'tok')).toBe(true);
  });

  it('drops_message_content_and_contact_fields', async () => {
    const dirty = fx('conversations_open_page1') as { data: { payload: Record<string, unknown>[] } };
    dirty.data.payload[0]!.messages = [{ content: 'SEGREDO 11999998888' }];
    (dirty.data.payload[0]!.meta as Record<string, unknown>).sender = { phone_number: '+5511999998888', name: 'Cliente' };
    const { fetchFn } = router({ list: json(dirty) });
    const out = JSON.stringify(await createWootdeskCollector(cfg, fetchFn).collect());
    expect(out).not.toContain('SEGREDO');
    expect(out).not.toContain('5511999998888');
    expect(out).not.toContain('Cliente');
  });

  it('first_response_is_null_when_api_returns_null', async () => {
    const s = { ...(fx('reports_summary') as object), avg_first_response_time: null };
    const { fetchFn } = router({ summary: json(s) });
    expect((await createWootdeskCollector(cfg, fetchFn).collect()).firstResponseAvgSec).toBeNull();
  });

  it('throws_on_http_401', async () => {
    const { fetchFn } = router({ meta: json({ error: 'nope' }, 401) });
    await expect(createWootdeskCollector(cfg, fetchFn).collect()).rejects.toThrow(/401/);
  });
});
