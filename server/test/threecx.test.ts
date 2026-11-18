import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createThreeCxCollector } from '../src/collectors/threecx.js';
import type { Config } from '../src/config.js';

const fx = (n: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/threecx_${n}.json`, import.meta.url), 'utf8'));
const cfg = { threecx: { url: 'https://p.test:5001', clientId: 'painel', clientSecret: 'sec' } } as Config;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function setup(opts: { apiStatuses?: number[] } = {}) {
  const urls: string[] = [];
  let tokens = 0;
  const statuses = [...(opts.apiStatuses ?? [])];
  const fetchFn = (async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/connect/token')) return json({ access_token: `t${++tokens}`, expires_in: 3600 });
    const forced = statuses.shift();
    if (forced && forced !== 200) return json({}, forced);
    if (url.includes('/ActiveCalls')) return json(fx('activecalls'));
    if (url.includes('/Queues')) return json(fx('queues'));
    if (url.includes('/Users')) return json(fx('users'));
    return json({}, 404);
  }) as typeof fetch;
  return { fetchFn, urls, tokenCount: () => tokens };
}

describe('threecx collector', () => {
  it('maps_fixture_to_ThreeCxData', async () => {
    const { fetchFn } = setup();
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data).toEqual({
      activeCalls: 2,
      missedToday: null,
      queueWaiting: 2,
      agents: [
        { name: 'Ana', status: 'Available' },
        { name: 'Beto', status: 'Away' },
      ],
    });
  });

  it('requests_token_once_and_reuses_until_expiry', async () => {
    const { fetchFn, tokenCount } = setup();
    let now = 0;
    const c = createThreeCxCollector(cfg, fetchFn, () => now);
    await c.collect();
    now = 30 * 60_000;
    await c.collect();
    expect(tokenCount()).toBe(1);
  });

  it('renews_token_after_55min', async () => {
    const { fetchFn, tokenCount } = setup();
    let now = 0;
    const c = createThreeCxCollector(cfg, fetchFn, () => now);
    await c.collect();
    now = 56 * 60_000;
    await c.collect();
    expect(tokenCount()).toBe(2);
  });

  it('never_outputs_caller_or_callee_numbers', async () => {
    const { fetchFn } = setup();
    const out = JSON.stringify(await createThreeCxCollector(cfg, fetchFn).collect());
    expect(out).not.toMatch(/Caller|Callee|8000|8003/);
  });

  it('selects_only_needed_user_fields_never_secrets', async () => {
    const { fetchFn, urls } = setup();
    await createThreeCxCollector(cfg, fetchFn).collect();
    const usersUrl = urls.find((u) => u.includes('/Users'))!;
    expect(usersUrl).toContain('$select=');
    expect(usersUrl).not.toMatch(/VMPIN|AuthPassword|DeskphonePassword/);
    expect(urls.filter((u) => u.includes('/Users') || u.includes('/ActiveCalls')).every((u) => u.includes('$select='))).toBe(true);
  });

  it('retries_once_with_new_token_after_401', async () => {
    const { fetchFn, tokenCount } = setup({ apiStatuses: [401] });
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data.activeCalls).toBe(2);
    expect(tokenCount()).toBe(2);
  });

  it('throws_on_persistent_401', async () => {
    const { fetchFn } = setup({ apiStatuses: [401, 401, 401, 401, 401, 401] });
    await expect(createThreeCxCollector(cfg, fetchFn).collect()).rejects.toThrow(/401/);
  });
});
