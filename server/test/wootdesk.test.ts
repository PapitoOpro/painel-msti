import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createWootdeskCollector } from '../src/collectors/wootdesk.js';
import type { Config } from '../src/config.js';

const fx = (n: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/wootdesk_${n}.json`, import.meta.url), 'utf8'));
const cfg = {
  wootdesk: { url: 'https://w.test', accountId: '3', token: 'tok' },
  sla: { limitMin: 10, holidays: [] as string[] },
  ignoreAgents: ['Agente TV'],
} as Config;
const NOW = () => new Date('2026-11-18T13:20:00Z'); // Wed 10:20 Sao Paulo

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function router(overrides: Partial<Record<string, Response>> = {}): { fetchFn: typeof fetch; calls: string[]; headers: Headers[] } {
  const calls: string[] = [];
  const headers: Headers[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    headers.push(new Headers(init?.headers));
    if (url.includes('/agents')) return overrides.agents ?? json(fx('agents'));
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
    const data = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    expect(data).toMatchObject({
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

  it('drops_message_content_and_phone_numbers', async () => {
    const dirty = fx('conversations_open_page1') as { data: { payload: Record<string, unknown>[] } };
    dirty.data.payload[0]!.messages = [{ content: 'SEGREDO 11999998888' }];
    (dirty.data.payload[0]!.meta as Record<string, unknown>).sender = { phone_number: '+5511999998888', name: 'Cliente' };
    const { fetchFn } = router({ list: json(dirty) });
    const out = JSON.stringify(await createWootdeskCollector(cfg, fetchFn).collect());
    expect(out).not.toContain('SEGREDO');
    expect(out).not.toContain('5511999998888');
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

  it('agent_status_excludes_ignored_accounts', async () => {
    const { fetchFn } = router();
    const data = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    expect(data.agentsStatus.map((a) => a.name)).not.toContain('Agente TV');
    expect(data.agentsStatus).toContainEqual({ name: 'Rildo', status: 'online' });
    expect(data.agentsStatus).toContainEqual({ name: 'Thiago', status: 'busy' });
    expect(data.agentsStatus).toContainEqual({ name: 'Gabriela', status: 'offline' });
  });

  it('sla_splits_recent_overdue_from_old_backlog_and_keeps_groups_out', async () => {
    const { fetchFn } = router({ list: json(fx('conversations_sla')) });
    const { sla } = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    expect(sla.limitMin).toBe(10);
    expect(sla.overdue.map((c) => c.id)).toEqual([101]);
    expect(sla.overdue[0]).toMatchObject({ contact: 'Cliente A', assignee: 'Rildo', waitingMin: 15 });
    expect(sla.near.map((c) => c.id)).toEqual([102]);
    // waiting more than one business day (540 min) goes to the old backlog, not the "overdue" banner
    expect(sla.backlog.map((c) => c.id)).toEqual([105, 107]);
    expect(sla.backlog[0]).toMatchObject({ waitingMin: 1160 });
    expect(sla.outsideHours.count).toBe(0);
  });

  it('whatsapp_group_conversations_never_count_as_overdue_or_backlog', async () => {
    const { fetchFn } = router({ list: json(fx('conversations_sla')) });
    const { sla } = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    const slaIds = [...sla.overdue, ...sla.near, ...sla.backlog, ...sla.outsideHours.conversations].map((c) => c.id);
    expect(slaIds).not.toContain(106);
    expect(sla.groups.map((c) => c.id)).toEqual([106]);
    expect(sla.groups[0]).toMatchObject({ contact: 'Grupo Tecnico', assignee: null });
  });

  it('sunday_message_is_outside_hours_until_monday_09_00', async () => {
    const sunday = { data: { meta: {}, payload: [{ id: 105, waiting_since: 1794783600, meta: { assignee: null, sender: { name: 'Cliente E' } } }] } };
    const mondayEarly = () => new Date('2026-11-16T11:00:00Z'); // Mon 08:00 Sao Paulo
    const { fetchFn } = router({ list: json(sunday) });
    const { sla } = await createWootdeskCollector(cfg, fetchFn, mondayEarly).collect();
    expect(sla.outsideHours.count).toBe(1);
    expect(sla.outsideHours.conversations[0]).toMatchObject({ id: 105, contact: 'Cliente E', assignee: null });
    expect(sla.outsideHours.oldestAt).toBe('2026-11-15T23:00:00.000Z');
    expect(sla.overdue).toEqual([]);
  });

  it('never_outputs_phone_numbers_in_sla_or_anywhere', async () => {
    const { fetchFn } = router({ list: json(fx('conversations_sla')) });
    const out = JSON.stringify(await createWootdeskCollector(cfg, fetchFn, NOW).collect());
    expect(out).not.toContain('phone');
    expect(out).not.toContain('5511999990001');
  });

  it('status_events_appear_when_agent_status_changes_between_collections', async () => {
    let call = 0;
    const base = router();
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/agents')) {
        call++;
        const agents = (fx('agents') as { name: string; availability_status: string }[]).map((a) =>
          a.name === 'Rildo' && call > 1 ? { ...a, availability_status: 'offline' } : a,
        );
        return json(agents);
      }
      return base.fetchFn(input, init);
    }) as typeof fetch;
    const c = createWootdeskCollector(cfg, fetchFn, NOW);
    await c.collect();
    const second = await c.collect();
    expect(second.statusEvents[0]).toMatchObject({ name: 'Rildo', from: 'online', to: 'offline' });
  });

  it('waiting_since_zero_means_nobody_waiting_not_1970', async () => {
    const zero = { data: { meta: {}, payload: [{ id: 7, waiting_since: 0, meta: { assignee: { name: 'Rildo' }, sender: { name: 'Cliente' } } }] } };
    const { fetchFn } = router({ list: json(zero) });
    const { sla } = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    expect(sla.overdue).toEqual([]);
    expect(sla.near).toEqual([]);
    expect(sla.outsideHours.count).toBe(0);
  });

  it('contact_name_that_is_a_phone_number_is_hidden', async () => {
    const list = { data: { meta: {}, payload: [
      { id: 8, waiting_since: 1795007100, meta: { assignee: { name: 'Rildo' }, sender: { name: '+55 11 99999-0001' } } },
      { id: 9, waiting_since: 1795007100, meta: { assignee: { name: 'Rildo' }, sender: { name: '5511999990002' } } },
    ] } };
    const { fetchFn } = router({ list: json(list) });
    const { sla } = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    expect(sla.overdue.map((c) => c.contact)).toEqual([null, null]);
    expect(JSON.stringify(sla)).not.toMatch(/99999-0001|5511999990002/);
  });

  it('unassigned_non_group_conversation_counts_against_the_deadline', async () => {
    // customer wrote at 10:05, nobody took it (limbo): must show as overdue, with no assignee
    const limbo = { data: { meta: {}, payload: [{ id: 9, waiting_since: 1795007100, meta: { assignee: null, sender: { name: 'Cliente Z', identifier: '5511988887777@s.whatsapp.net' } } }] } };
    const { fetchFn } = router({ list: json(limbo) });
    const { sla } = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    expect(sla.overdue).toEqual([{ id: 9, contact: 'Cliente Z', assignee: null, waitingMin: 15 }]);
    expect(sla.groups).toEqual([]);
  });
});
