import { describe, expect, it } from 'vitest';
import { createWootdeskStats } from '../src/desempenho/wootdeskStats.js';

const cfg = { url: 'https://woot.test', accountId: '3', token: 't' };
const unix = (iso: string): number => Date.parse(`${iso}-03:00`) / 1000;
const NOW = new Date('2026-12-09T15:00:00-03:00');

interface Conv {
  id: number;
  created: string;
  reply?: string;
  agent?: string;
  group?: boolean;
  status?: string;
  resolved?: string;
  activity?: string;
}

const conv = (c: Conv) => ({
  id: c.id,
  status: c.status ?? 'open',
  created_at: unix(c.created),
  first_reply_created_at: c.reply ? unix(c.reply) : null,
  last_activity_at: unix(c.activity ?? c.reply ?? c.created),
  last_resolved_at: c.resolved ? unix(c.resolved) : null,
  meta: {
    assignee: c.agent ? { name: c.agent } : null,
    sender: { identifier: c.group ? '120363@g.us' : '5511999990000@s.whatsapp.net' },
  },
});

function fakeFetch(pages: ReturnType<typeof conv>[][], csat: { rating: number; conversation_id: number; assigned_agent?: { name: string } | null }[], fail = false) {
  const calls: string[] = [];
  const fn = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (fail) return new Response('{}', { status: 500 });
    const page = Number(new URL(url).searchParams.get('page') ?? '1');
    if (url.includes('/conversations?')) return Response.json({ data: { payload: pages[page - 1] ?? [] } });
    if (url.includes('/csat_survey_responses?')) return Response.json(page === 1 ? csat : []);
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { fn, calls };
}

describe('wootdeskStats', () => {
  it('first_response_counts_business_minutes_and_excludes_groups', async () => {
    const { fn } = fakeFetch(
      [
        [
          conv({ id: 1, created: '2026-12-07T17:50:00', reply: '2026-12-08T09:05:00', agent: 'Victor' }), // 15 business min
          conv({ id: 2, created: '2026-12-07T10:00:00', reply: '2026-12-07T10:31:00', agent: 'Victor' }), // 31: late
          conv({ id: 3, created: '2026-12-07T10:00:00', reply: '2026-12-07T12:00:00', agent: 'Victor', group: true }),
        ],
      ],
      [],
    );
    const stats = await createWootdeskStats(cfg, [], fn, () => NOW)();
    expect(stats.get('Victor')!.firstResponse).toEqual({ ok: 1, total: 2 });
  });

  it('unanswered_past_30_counts_late_unanswered_within_is_pending', async () => {
    const { fn } = fakeFetch(
      [
        [
          conv({ id: 4, created: '2026-12-09T14:50:00', agent: 'Rildo' }), // 10 min: pending
          conv({ id: 5, created: '2026-12-09T14:00:00', agent: 'Rildo' }), // 60 min: late
        ],
      ],
      [],
    );
    const stats = await createWootdeskStats(cfg, [], fn, () => NOW)();
    expect(stats.get('Rildo')!.firstResponse).toEqual({ ok: 0, total: 1 });
  });

  it('only_conversations_created_this_month', async () => {
    const { fn, calls } = fakeFetch(
      [
        [conv({ id: 6, created: '2026-12-02T10:00:00', reply: '2026-12-02T10:05:00', agent: 'Thiago' })],
        [conv({ id: 7, created: '2026-11-28T10:00:00', reply: '2026-11-28T10:05:00', agent: 'Thiago', activity: '2026-12-01T09:00:00' })],
        [conv({ id: 8, created: '2026-11-20T10:00:00', reply: '2026-11-20T10:05:00', agent: 'Thiago' })],
        [conv({ id: 9, created: '2026-11-10T10:00:00', reply: '2026-11-10T10:05:00', agent: 'Thiago' })],
      ],
      [],
    );
    const stats = await createWootdeskStats(cfg, [], fn, () => NOW)();
    expect(stats.get('Thiago')!.firstResponse).toEqual({ ok: 1, total: 1 });
    // Page 3 is entirely before December: paging stops there.
    expect(calls.filter((u) => u.includes('/conversations?')).length).toBe(3);
  });

  it('csat_good_is_rating_4_or_5_and_avg', async () => {
    const { fn } = fakeFetch(
      [[conv({ id: 10, created: '2026-12-02T10:00:00', reply: '2026-12-02T10:05:00', agent: 'Gabriela', status: 'resolved', resolved: '2026-12-02T11:00:00' })]],
      [
        { rating: 5, conversation_id: 10, assigned_agent: null },
        { rating: 3, conversation_id: 99, assigned_agent: { name: 'Gabriela' } },
        { rating: 4, conversation_id: 98, assigned_agent: { name: 'Victor' } },
      ],
    );
    const stats = await createWootdeskStats(cfg, [], fn, () => NOW)();
    expect(stats.get('Gabriela')!.csat).toMatchObject({ good: 1, total: 2, avg: 4 });
    expect(stats.get('Victor')!.csat).toMatchObject({ good: 1, total: 1, avg: 4 });
  });

  it('sent_is_resolved_conversations_this_month_never_below_answers', async () => {
    const { fn } = fakeFetch(
      [
        [
          conv({ id: 11, created: '2026-12-02T10:00:00', agent: 'Gabriela', status: 'resolved', resolved: '2026-12-03T10:00:00' }),
          conv({ id: 12, created: '2026-12-02T10:00:00', agent: 'Gabriela', status: 'resolved', resolved: '2026-12-04T10:00:00' }),
          conv({ id: 13, created: '2026-12-02T10:00:00', agent: 'Gabriela', status: 'resolved', resolved: '2026-12-04T10:00:00', group: true }),
          conv({ id: 14, created: '2026-12-02T10:00:00', agent: 'Victor', status: 'open' }),
        ],
      ],
      [
        { rating: 5, conversation_id: 1, assigned_agent: { name: 'Victor' } },
        { rating: 5, conversation_id: 2, assigned_agent: { name: 'Victor' } },
      ],
    );
    const stats = await createWootdeskStats(cfg, [], fn, () => NOW)();
    expect(stats.get('Gabriela')!.csat.sent).toBe(2);
    expect(stats.get('Victor')!.csat.sent).toBe(2);
  });

  it('http_error_rejects', async () => {
    const { fn } = fakeFetch([], [], true);
    await expect(createWootdeskStats(cfg, [], fn, () => NOW)()).rejects.toThrow(/wootdesk/);
  });
});
