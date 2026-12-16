import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { buildServer } from '../src/http.js';
import { createNoticeSender } from '../src/mailer.js';
import { createNovidadesService, noticeMessage, TDN_DOWN, watchedPages, type NoticeMessage } from '../src/novidades/service.js';
import { NovidadesStore, type Novidade } from '../src/novidades/store.js';
import { createTdnClient, plainText, type TdnClient, type TdnPage } from '../src/novidades/tdn.js';
import { Store } from '../src/store.js';

const file = (): string => join(mkdtempSync(join(tmpdir(), 'novidades-')), 'novidades-totvs.json');
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const page = (id: string, title: string, when = '2026-02-11T15:09:00.683-03:00') => ({ id, type: 'page', title, version: { when } });

describe('plainText', () => {
  it('drops_markup_and_decodes_entities', () => {
    expect(plainText('<p>Corre&ccedil;&atilde;o &amp; <b>melhoria</b>&nbsp;no&#32;PDV</p><style>x{}</style>')).toBe('Corre&ccedil;&atilde;o & melhoria no PDV');
    expect(plainText('<p>Corre&#231;&#xe3;o</p>')).toBe('Correção');
  });

  it('cuts_long_text_at_a_word', () => {
    const out = plainText(`<p>${'palavra '.repeat(80)}</p>`, 50);
    expect(out.length).toBeLessThanOrEqual(51);
    expect(out.endsWith('palavra…')).toBe(true);
  });
});

describe('createTdnClient', () => {
  it('sends_a_browser_user_agent_and_reads_every_page_of_children', async () => {
    const calls: { url: string; ua: string | null }[] = [];
    const first = Array.from({ length: 100 }, (_, i) => page(String(1000 + i), `Release ${i}`));
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, ua: new Headers(init?.headers).get('user-agent') });
      return json(url.includes('start=0') ? { results: first, size: 100 } : { results: [page('2000', 'Release PDV 4.2602.0001')], size: 1 });
    }) as typeof fetch;
    const out = await createTdnClient('https://tdn.totvs.com/', fetchFn).children('1040997774');
    expect(out).toHaveLength(101);
    expect(out.at(-1)).toEqual({
      id: '2000',
      title: 'Release PDV 4.2602.0001',
      when: '2026-02-11T15:09:00.683-03:00',
      url: 'https://tdn.totvs.com/pages/viewpage.action?pageId=2000',
    });
    expect(calls[0]!.url).toBe('https://tdn.totvs.com/rest/api/content/1040997774/child/page?limit=100&start=0&expand=version');
    expect(calls.every((c) => c.ua?.startsWith('Mozilla/5.0'))).toBe(true);
  });

  it('fails_on_http_errors_and_unexpected_bodies', async () => {
    await expect(createTdnClient('https://tdn.totvs.com', (async () => json({}, 403)) as typeof fetch).page('1')).rejects.toThrow('http 403');
    await expect(createTdnClient('https://tdn.totvs.com', (async () => json({ nada: 1 })) as typeof fetch).page('1')).rejects.toThrow('unexpected');
  });

  it('page_brings_the_ancestors_and_excerpt_the_plain_text', async () => {
    const fetchFn = (async (url: string) =>
      url.includes('body.view')
        ? json({ id: '9', title: 'R', body: { view: { value: '<h2>Novidades</h2><p>Nova tela</p>' } } })
        : json({ id: '1040997774', title: 'Expedição 2026 Food PDV', ancestors: [{ id: 1, title: 'TDN' }, { id: '77', title: 'Food PDV' }] })) as typeof fetch;
    const c = createTdnClient('https://tdn.totvs.com', fetchFn);
    expect((await c.page('1040997774')).ancestors).toEqual([{ id: '1', title: 'TDN' }, { id: '77', title: 'Food PDV' }]);
    expect(await c.excerpt('9')).toBe('Novidades Nova tela');
  });
});

describe('watchedPages', () => {
  it('follows_the_same_and_later_years_of_food_pdv_only', () => {
    const anchor = { id: '1', title: 'Expedição 2026 Food PDV' };
    const out = watchedPages(anchor, [
      anchor,
      { id: '0', title: 'Expedição 2025 Food PDV' },
      { id: '2', title: 'Expedicao 2027 Food PDV' },
      { id: '3', title: 'Expedição 2027 Food Back Office' },
      { id: '4', title: 'Documentos de referência' },
    ]);
    expect(out.map((p) => p.id)).toEqual(['1', '2']);
  });
});

/** A fake TDN: the anchor 'A' (2026) under the parent 'P'; children per page id are editable by each test. */
function fakeTdn(children: Record<string, TdnPage[]>, opts: { down?: boolean } = {}): TdnClient & { excerpts: string[] } {
  const excerpts: string[] = [];
  return {
    excerpts,
    async page(id) {
      if (opts.down) throw new Error('tdn: http 403');
      return { id, title: 'Expedição 2026 Food PDV', ancestors: [{ id: 'R', title: 'Raiz' }, { id: 'P', title: 'Food PDV' }] };
    },
    async children(id) {
      return children[id] ?? [];
    },
    async excerpt(id) {
      excerpts.push(id);
      return `Resumo de ${id}`;
    },
  };
}
const rel = (id: string, when: string): TdnPage => ({ id, title: `Release ${id}`, when, url: `https://tdn.totvs.com/pages/viewpage.action?pageId=${id}` });

function setup(children: Record<string, TdnPage[]>, opts: { down?: boolean; failSend?: boolean; recipients?: string[] } = {}) {
  const sent: NoticeMessage[] = [];
  const store = new NovidadesStore(file());
  let now = new Date('2026-12-16T12:00:00Z');
  const tdn = fakeTdn(children, opts);
  const svc = createNovidadesService({
    client: tdn,
    store,
    anchorId: 'A',
    recipients: () => opts.recipients ?? ['Victor@mstiautomacao.com.br', 'victor@mstiautomacao.com.br', 'ana@mstiautomacao.com.br'],
    send: async (m) => {
      if (opts.failSend) throw new Error('smtp down');
      sent.push(m);
    },
    link: 'https://tecnico.mstiautomacao.com.br/painel/novidades',
    now: () => now,
  });
  return { svc, store, sent, tdn, children, opts, setNow: (d: string) => (now = new Date(d)) };
}

describe('novidades service', () => {
  const tree = (): Record<string, TdnPage[]> => ({
    P: [
      { ...rel('A', '2026-01-01T00:00:00Z'), title: 'Expedição 2026 Food PDV' },
      { ...rel('B', '2026-12-01T00:00:00Z'), title: 'Expedição 2027 Food PDV' },
    ],
    A: [rel('1', '2026-02-11T18:09:00Z'), rel('2', '2026-03-01T12:00:00Z')],
    B: [],
  });

  it('first_reading_records_what_exists_without_e_mail', async () => {
    const t = setup(tree());
    await t.svc.refresh();
    expect(t.sent).toEqual([]);
    const v = t.svc.view();
    expect(v.error).toBeNull();
    expect(v.updatedAt).toBe('2026-12-16T12:00:00.000Z');
    expect(v.items.map((i) => [i.id, i.nova, i.expedicao, i.excerpt])).toEqual([
      ['2', false, 'Expedição 2026 Food PDV', 'Resumo de 2'],
      ['1', false, 'Expedição 2026 Food PDV', 'Resumo de 1'],
    ]);
  });

  it('a_new_release_even_in_next_years_page_is_e_mailed_once_in_blind_copy', async () => {
    const t = setup(tree());
    await t.svc.refresh();
    t.children.B = [rel('3', '2027-01-10T12:00:00Z')];
    t.tdn.excerpts.length = 0;
    await t.svc.refresh();
    expect(t.tdn.excerpts).toEqual(['3']);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]!.bcc).toEqual(['victor@mstiautomacao.com.br', 'ana@mstiautomacao.com.br']);
    expect(t.sent[0]!.subject).toBe('Novidade TOTVS: Release 3');
    expect(t.sent[0]!.text).toContain('Expedição 2027 Food PDV');
    const top = t.svc.view().items[0]!;
    expect([top.id, top.nova]).toEqual(['3', true]);
    await t.svc.refresh();
    expect(t.sent).toHaveLength(1);
    t.setNow('2026-12-24T12:00:00Z');
    expect(t.svc.view().items[0]!.nova).toBe(false);
  });

  it('a_failed_send_is_retried_on_the_next_reading', async () => {
    const t = setup(tree());
    await t.svc.refresh();
    t.children.A = [...t.children.A!, rel('9', '2026-12-15T12:00:00Z')];
    t.opts.failSend = true;
    await t.svc.refresh();
    expect(t.sent).toEqual([]);
    expect(t.store.pending().map((p) => p.id)).toEqual(['9']);
    t.opts.failSend = false;
    await t.svc.refresh();
    expect(t.sent.map((m) => m.subject)).toEqual(['Novidade TOTVS: Release 9']);
    expect(t.store.pending()).toEqual([]);
  });

  it('tdn_down_keeps_the_last_list_and_says_so', async () => {
    const t = setup(tree());
    await t.svc.refresh();
    t.opts.down = true;
    t.setNow('2026-12-16T18:00:00Z');
    await t.svc.refresh();
    const v = t.svc.view();
    expect([v.error, v.updatedAt, v.items.length]).toEqual([TDN_DOWN, '2026-12-16T12:00:00.000Z', 2]);
    const never = setup(tree(), { down: true });
    await never.svc.refresh();
    expect(never.svc.view()).toEqual({ updatedAt: null, error: TDN_DOWN, items: [] });
  });

  it('concurrent_refreshes_share_one_reading', async () => {
    const t = setup(tree());
    await t.svc.refresh();
    t.children.A = [...t.children.A!, rel('9', '2026-12-15T12:00:00Z')];
    await Promise.all([t.svc.refresh(), t.svc.refresh()]);
    expect(t.sent).toHaveLength(1);
  });

  it('survives_a_restart_from_the_file', async () => {
    const path = file();
    const svc = (sent: NoticeMessage[], children: Record<string, TdnPage[]>) =>
      createNovidadesService({ client: fakeTdn(children), store: new NovidadesStore(path), anchorId: 'A', recipients: () => ['a@mstiautomacao.com.br'], send: async (m) => void sent.push(m), link: 'https://x.test/' });
    const sent: NoticeMessage[] = [];
    await svc(sent, tree()).refresh();
    await svc(sent, tree()).refresh();
    expect(sent).toEqual([]);
    expect(JSON.parse(readFileSync(path, 'utf8')).seeded).toBe(true);
  });

  it('an_invalid_file_starts_empty', () => {
    const path = file();
    writeFileSync(path, '{"seeded": "sim"}');
    expect(new NovidadesStore(path).seeded).toBe(false);
  });
});

describe('noticeMessage', () => {
  const item = (id: string, over: Partial<Novidade> = {}): Novidade => ({
    id,
    title: `Release ${id}`,
    expedicao: 'Expedição 2026 Food PDV',
    when: '2026-02-11T18:09:00Z',
    url: `https://tdn.totvs.com/pages/viewpage.action?pageId=${id}`,
    excerpt: '',
    foundAt: null,
    ...over,
  });

  it('escapes_html_and_lists_at_most_15', () => {
    const items = [item('1', { title: '<script>x</script>', excerpt: 'a & b' }), ...Array.from({ length: 16 }, (_, i) => item(String(i + 2)))];
    const m = noticeMessage(items, 'https://tecnico.mstiautomacao.com.br/painel/novidades');
    expect(m.subject).toBe('17 novidades TOTVS no TDN');
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.html).toContain('a &amp; b');
    expect(m.html).toContain('E mais 2 no painel.');
    expect(m.text).toContain('11/02/2026');
  });
});

describe('createNoticeSender', () => {
  it('addresses_the_sender_and_hides_the_list_in_bcc', async () => {
    const got: Record<string, unknown>[] = [];
    const send = createNoticeSender('painel@mstiautomacao.com.br', { sendMail: async (m) => void got.push(m) });
    await send({ bcc: ['a@x.com', 'b@x.com'], subject: 's', text: 't', html: 'h' });
    expect(got[0]).toMatchObject({ from: 'painel@mstiautomacao.com.br', to: 'painel@mstiautomacao.com.br', bcc: 'a@x.com, b@x.com', subject: 's' });
  });
});

describe('novidades route and config', () => {
  it('requires_a_session', async () => {
    const app = buildServer({
      store: new Store(),
      mailer: { sendCode: async () => undefined },
      canLogin: () => true,
      sessionSecret: 'x'.repeat(32),
      secureCookie: false,
      novidades: { view: () => ({ updatedAt: null, error: null, items: [] }) },
    });
    await app.ready();
    expect((await app.inject({ method: 'GET', url: '/api/novidades' })).statusCode).toBe(401);
    await app.close();
  });

  it('is_on_by_default_and_an_empty_page_id_turns_it_off', () => {
    const base: NodeJS.ProcessEnv = {
      WOOTDESK_URL: 'https://app.wootdesk.com.br',
      WOOTDESK_ACCOUNT_ID: '3',
      WOOTDESK_TOKEN: 't1',
      THREECX_URL: 'https://msti.my3cx.com.br:5001',
      THREECX_CLIENT_ID: 'painel',
      THREECX_CLIENT_SECRET: 's1',
      SESSION_SECRET: 'x'.repeat(32),
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_USER: 'u',
      SMTP_PASS: 'p',
      SMTP_FROM: 'painel@mstiautomacao.com.br',
    };
    expect(loadConfig(base).tdn).toEqual({
      pageId: '1040997774',
      url: 'https://tdn.totvs.com',
      refreshMs: 21_600_000,
      link: 'https://tecnico.mstiautomacao.com.br/painel/novidades',
    });
    expect(loadConfig({ ...base, TDN_PAGE_ID: '' }).tdn).toBeNull();
    expect(() => loadConfig({ ...base, TDN_PAGE_ID: '12; rm' })).toThrow(/TDN_PAGE_ID/);
  });
});
