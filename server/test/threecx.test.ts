import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createThreeCxCollector } from '../src/collectors/threecx.js';
import type { Config } from '../src/config.js';

const fx = (n: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/threecx_${n}.json`, import.meta.url), 'utf8'));
const cfg = { threecx: { url: 'https://p.test:5001', clientId: 'painel', clientSecret: 'sec', countedQueues: ['8000'], longCallMin: 15, ignoreAgents: ['Telepol Manutenção'] } } as Config;
const json = (b: unknown, status = 200): Response =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function setup(opts: { apiStatuses?: number[]; report?: Response; callLog?: (url: string) => Response } = {}) {
  const urls: string[] = [];
  let tokens = 0;
  const statuses = [...(opts.apiStatuses ?? [])];
  const fetchFn = (async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/connect/token')) return json({ access_token: `t${++tokens}`, expires_in: 3600 });
    const forced = statuses.shift();
    if (forced && forced !== 200) return json({}, forced);
    if (url.includes('ReportQueuePerformanceOverview')) return opts.report ?? json(fx('queueperf'));
    if (url.includes('ReportCallLogData')) return opts.callLog ? opts.callLog(url) : json(fx('calllog'));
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
      missedToday: 5,
      answeredToday: 48,
      answeredByAgent: [
        { name: 'Agente 101', answered: 20, talkSec: 600 },
        { name: 'Agente 102', answered: 20, talkSec: 600 },
      ],
      queueWaiting: 1,
      longCallMin: 15,
      disconnected: 1,
      agents: [
        { name: 'Ana', status: 'Disponível', inCall: true, queueLoggedIn: true },
        { name: 'Beto', status: 'Ausente', inCall: true, queueLoggedIn: false },
      ],
      calls: [
        { agents: ['Beto'], seconds: 1200 },
        { agents: ['Ana'], seconds: 300 },
      ],
      abandonedToday: [
        { at: '2026-12-11T12:30:00.250Z', phone: '11900000003', contact: null, outcome: 'semRetorno', agent: null, outcomeAt: null },
        { at: '2026-12-11T12:10:00.000Z', phone: '11900000001', contact: 'Restaurante Teste', outcome: 'retornada', agent: 'Agente 101', outcomeAt: '2026-12-11T13:00:00.500Z' },
      ],
    });
  });

  it('requests_today_call_log_with_pagination', async () => {
    const page = (n: number) => ({ value: Array.from({ length: n }, (_, i) => ({ MainCallHistoryId: `x${i}`, StartTime: '2026-12-11T12:00:00Z', Direction: 'Internal', CallType: 'Extension', Answered: true })) });
    const pages: string[] = [];
    const { fetchFn } = setup({ callLog: (url) => (pages.push(url), json(page(pages.length === 1 ? 1000 : 3))) });
    const now = Date.parse('2026-12-11T15:00:00Z');
    const data = await createThreeCxCollector(cfg, fetchFn, () => now).collect();
    expect(pages).toHaveLength(2);
    expect(pages[0]).toContain('periodFrom=2026-12-11T03:00:00Z');
    expect(pages[0]).toContain('hidePcalls=true');
    expect(decodeURIComponent(pages[1])).toContain('$skip=1000');
    expect(data.abandonedToday).toEqual([]);
  });

  it('slow_call_log_does_not_hold_the_card', async () => {
    const { fetchFn } = setup({ callLog: () => new Promise<Response>(() => {}) as unknown as Response });
    const started = Date.now();
    const data = await createThreeCxCollector(cfg, fetchFn, Date.now, 50).collect();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(data.abandonedToday).toBeNull();
    expect(data.missedToday).toBe(5);
  });

  it('call_log_failure_keeps_card_and_sets_null', async () => {
    const { fetchFn } = setup({ callLog: () => json({}, 500) });
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data.abandonedToday).toBeNull();
    expect(data.missedToday).toBe(5);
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
    const { abandonedToday: _phonesOnPurpose, ...rest } = await createThreeCxCollector(cfg, fetchFn).collect();
    const out = JSON.stringify(rest);
    expect(out).not.toMatch(/Caller|Callee|8000|8003/);
  });

  it('selects_only_needed_user_fields_never_secrets', async () => {
    const { fetchFn, urls } = setup();
    await createThreeCxCollector(cfg, fetchFn).collect();
    const usersUrl = urls.find((u) => u.includes('/Users'))!;
    expect(usersUrl).toContain('$select=');
    expect(usersUrl).not.toMatch(/VMPIN|AuthPassword|DeskphonePassword/);
    expect(usersUrl).toContain('Number');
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

  it('missed_today_counts_only_the_configured_queues_received_minus_answered', async () => {
    const { fetchFn } = setup();
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data.missedToday).toBe(5); // Fila Diurno: 53 received - 48 answered; the night queue is ignored
    const both = { ...cfg, threecx: { ...cfg.threecx, countedQueues: ['8000', '8003'] } } as Config;
    expect((await createThreeCxCollector(both, setup().fetchFn).collect()).missedToday).toBe(14);
  });

  it('report_covers_today_in_sao_paulo_time', async () => {
    const { fetchFn, urls } = setup();
    const now = Date.parse('2026-11-18T13:20:00Z'); // Wed 10:20 Sao Paulo
    await createThreeCxCollector(cfg, fetchFn, () => now).collect();
    const url = urls.find((u) => u.includes('ReportQueuePerformanceOverview'))!;
    expect(url).toContain('periodFrom=2026-11-18T03:00:00Z');
    expect(url).toContain('periodTo=2026-11-18T13:20:00Z');
  });

  it('report_failure_keeps_the_rest_of_the_card_and_shows_missed_as_null', async () => {
    const { fetchFn } = setup({ report: json({}, 403) });
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data.missedToday).toBeNull();
    expect(data.activeCalls).toBe(2);
    expect(data.agents).toHaveLength(2);
  });

  it('missed_is_never_negative', async () => {
    const odd = { value: [{ QueueDn: '8000', QueueDisplayName: 'x', ExtensionDn: '1', ExtensionDisplayName: 'y', QueueReceivedCount: 3, ExtensionAnsweredCount: 1, ExtensionDroppedCount: 0, TalkTime: '0', QueueAnsweredCount: 9, SortOrder: 1 }] };
    const { fetchFn } = setup({ report: json(odd) });
    expect((await createThreeCxCollector(cfg, fetchFn).collect()).missedToday).toBe(0);
  });

  it('never_outputs_external_phone_numbers_or_raw_party_strings', async () => {
    const { fetchFn } = setup();
    const { abandonedToday: _phonesOnPurpose, ...rest } = await createThreeCxCollector(cfg, fetchFn).collect();
    const out = JSON.stringify(rest);
    expect(out).not.toMatch(/11999990001|11988880002|11977770003|Caller|Callee/);
  });

  it('internal_call_between_two_agents_lists_both_and_unknown_parties_list_nobody', async () => {
    const calls = { value: [
      { Id: 9, Status: 'Talking', Caller: '1001 Ana', Callee: '1002 Beto', EstablishedAt: '2026-11-18T13:19:00Z', ServerNow: '2026-11-18T13:20:00Z' },
      { Id: 10, Status: 'Talking', Caller: '55 11900000000 (11900000000)', Callee: '55 11911111111 (11911111111)', EstablishedAt: '2026-11-18T13:19:30Z', ServerNow: '2026-11-18T13:20:00Z' },
    ] };
    const base = setup();
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) =>
      String(input).includes('/ActiveCalls') ? json(calls) : base.fetchFn(input, init)) as typeof fetch;
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data.calls).toEqual([{ agents: ['Ana', 'Beto'], seconds: 60 }, { agents: [], seconds: 30 }]);
  });

  it('seconds_never_negative_when_clock_skews', async () => {
    const calls = { value: [{ Id: 1, Status: 'Talking', Caller: '1001 Ana', Callee: '55 1 (1)', EstablishedAt: '2026-11-18T13:21:00Z', ServerNow: '2026-11-18T13:20:00Z' }] };
    const base = setup();
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) =>
      String(input).includes('/ActiveCalls') ? json(calls) : base.fetchFn(input, init)) as typeof fetch;
    expect((await createThreeCxCollector(cfg, fetchFn).collect()).calls[0]!.seconds).toBe(0);
  });

  it('ignored_agents_never_appear_in_the_agent_list_or_the_disconnected_count', async () => {
    const { fetchFn } = setup();
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data.agents.map((a) => a.name)).not.toContain('Telepol Manutenção');
    expect(data.disconnected).toBe(1); // only Caio; the ignored extension is not counted either way
  });

  it('call_with_only_an_ignored_agent_is_not_counted_and_mixed_call_shows_only_the_real_agent', async () => {
    const calls = { value: [
      { Id: 1, Status: 'Talking', Caller: '1005 Telepol Manutenção', Callee: '55 11900000000 (11900000000)', EstablishedAt: '2026-11-18T13:10:00Z', ServerNow: '2026-11-18T13:20:00Z' },
      { Id: 2, Status: 'Talking', Caller: '1005 Telepol Manutenção', Callee: '1001 Ana', EstablishedAt: '2026-11-18T13:19:00Z', ServerNow: '2026-11-18T13:20:00Z' },
    ] };
    const base = setup();
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) =>
      String(input).includes('/ActiveCalls') ? json(calls) : base.fetchFn(input, init)) as typeof fetch;
    const data = await createThreeCxCollector(cfg, fetchFn).collect();
    expect(data.activeCalls).toBe(1);
    expect(data.calls).toEqual([{ agents: ['Ana'], seconds: 60 }]);
    expect(JSON.stringify(data)).not.toContain('Telepol');
  });

  it('answered_by_agent_sums_only_counted_queues_biggest_first_and_skips_ignored_agents', async () => {
    const report = json({
      value: [
        { QueueDn: '8000', ExtensionDisplayName: 'Ana', ExtensionAnsweredCount: 5, TalkTime: '00:02:30', QueueReceivedCount: 30, QueueAnsweredCount: 25 },
        { QueueDn: '8000', ExtensionDisplayName: 'Beto', ExtensionAnsweredCount: 12, TalkTime: '1.01:00:05', QueueReceivedCount: 30, QueueAnsweredCount: 25 },
        { QueueDn: '8000', ExtensionDisplayName: 'Telepol Manutenção', ExtensionAnsweredCount: 3, TalkTime: '00:00:10', QueueReceivedCount: 30, QueueAnsweredCount: 25 },
        { QueueDn: '8003', ExtensionDisplayName: 'Ana', ExtensionAnsweredCount: 9, TalkTime: '00:09:00', QueueReceivedCount: 4, QueueAnsweredCount: 4 },
      ],
    });
    const data = await createThreeCxCollector(cfg, setup({ report }).fetchFn).collect();
    expect(data.answeredToday).toBe(25);
    expect(data.answeredByAgent).toEqual([
      { name: 'Beto', answered: 12, talkSec: 90_005 },
      { name: 'Ana', answered: 5, talkSec: 150 },
    ]);
  });

  it('answered_fields_are_null_and_empty_when_the_report_is_unavailable', async () => {
    const data = await createThreeCxCollector(cfg, setup({ report: json({}, 500) }).fetchFn).collect();
    expect(data.answeredToday).toBeNull();
    expect(data.answeredByAgent).toEqual([]);
  });

  it('real_report_shape_iso_durations_and_rows_without_queue_counts', async () => {
    const report = json({
      value: [
        { QueueDn: '8000', ExtensionDisplayName: 'Ana', ExtensionAnsweredCount: 4, TalkTime: 'PT1H2M3.5S', QueueReceivedCount: 6, QueueAnsweredCount: 5 },
        { QueueDn: '8000', ExtensionDisplayName: 'Beto', QueueReceivedCount: 6, QueueAnsweredCount: 5 },
        { QueueDn: '8000', ExtensionDisplayName: 'Caio', ExtensionAnsweredCount: 1, TalkTime: 'PT0S', QueueReceivedCount: 6, QueueAnsweredCount: 5 },
        { QueueDn: '8003', ExtensionDisplayName: 'Ana' },
      ],
    });
    const data = await createThreeCxCollector(cfg, setup({ report }).fetchFn).collect();
    expect(data.missedToday).toBe(1);
    expect(data.answeredByAgent).toEqual([
      { name: 'Ana', answered: 4, talkSec: 3723 },
      { name: 'Caio', answered: 1, talkSec: 0 },
    ]);
  });
});
