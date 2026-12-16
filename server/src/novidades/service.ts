import { logger } from '../logger.js';
import type { Found, Novidade, NovidadesStore } from './store.js';
import type { TdnClient } from './tdn.js';

export interface NovidadeView extends Novidade {
  /** Found by the panel in the last NEW_DAYS days. */
  nova: boolean;
}

export interface NovidadesView {
  /** Last successful reading of TDN. */
  updatedAt: string | null;
  /** Set while TDN cannot be read; the list shows the last good reading. */
  error: string | null;
  items: NovidadeView[];
}

export interface NoticeMessage {
  bcc: string[];
  subject: string;
  text: string;
  html: string;
}

export interface NovidadesDeps {
  client: TdnClient;
  store: NovidadesStore;
  /** A known "Expedição AAAA Food PDV" page: its parent is where next years' pages show up. */
  anchorId: string;
  /** Who gets the e-mail (read on every send). */
  recipients: () => string[];
  send: (msg: NoticeMessage) => Promise<void>;
  /** The panel's page, linked from the e-mail. */
  link: string;
  now?: () => Date;
}

export interface NovidadesService {
  refresh(): Promise<void>;
  view(): NovidadesView;
}

const EXPEDICAO = /^Expedi[çc][ãa]o\s+(\d{4})\s+Food\s+PDV\s*$/i;
const NEW_DAYS = 7;
const SHOWN = 100;
const MAIL_ITEMS = 15;
const MAIL_TOPICS = 10;
export const TDN_DOWN = 'Não foi possível ler o TDN agora.';

const yearOf = (title: string): number | null => {
  const m = EXPEDICAO.exec(title.trim());
  return m ? Number(m[1]) : null;
};

/** The anchor plus its sibling "Expedição AAAA Food PDV" pages of the same year or later (next year's page). */
export function watchedPages(anchor: { id: string; title: string }, siblings: { id: string; title: string }[]): { id: string; title: string }[] {
  const from = yearOf(anchor.title);
  const later = siblings.filter((s) => {
    const y = yearOf(s.title);
    return s.id !== anchor.id && y !== null && (from === null || y >= from);
  });
  return [anchor, ...later];
}

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const day = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/** The e-mail announcing new releases (at most MAIL_ITEMS listed; the rest is on the panel page). */
export function noticeMessage(items: Novidade[], link: string): Omit<NoticeMessage, 'bcc'> {
  const shown = items.slice(0, MAIL_ITEMS);
  const more = items.length - shown.length;
  const subject = items.length === 1 ? `Novidade TOTVS: ${items[0]!.title}` : `${items.length} novidades TOTVS no TDN`;
  const topics = (i: Novidade) => ({ list: i.topics.slice(0, MAIL_TOPICS), more: Math.max(0, i.topics.length - MAIL_TOPICS) });
  const text = [
    'Novas publicações da TOTVS no TDN (Food PDV):',
    '',
    ...shown.flatMap((i) => {
      const t = topics(i);
      return [
        `• ${i.title} (${day(i.when)}) — ${i.expedicao}`,
        `  ${i.url}`,
        ...t.list.map((d) => `  - ${d.kind}: ${d.title}`),
        ...(t.more > 0 ? [`  - e mais ${t.more}`] : []),
        '',
      ];
    }),
    ...(more > 0 ? [`E mais ${more} no painel.`, ''] : []),
    `Todas as novidades: ${link}`,
  ].join('\n');
  const html = [
    '<p>Novas publicações da TOTVS no TDN (Food PDV):</p>',
    '<ul>',
    ...shown.map((i) => {
      const t = topics(i);
      const dts = t.list.map((d) => `<li>${escapeHtml(d.kind)}: <a href="${escapeHtml(d.url)}">${escapeHtml(d.title)}</a></li>`);
      if (t.more > 0) dts.push(`<li>e mais ${t.more}</li>`);
      return (
        `<li style="margin-bottom:12px"><a href="${escapeHtml(i.url)}"><strong>${escapeHtml(i.title)}</strong></a> · ${day(i.when)} · ${escapeHtml(i.expedicao)}` +
        (dts.length ? `<ul style="color:#555">${dts.join('')}</ul>` : '') +
        '</li>'
      );
    }),
    '</ul>',
    ...(more > 0 ? [`<p>E mais ${more} no painel.</p>`] : []),
    `<p><a href="${escapeHtml(link)}">Ver todas as novidades no painel</a></p>`,
  ].join('\n');
  return { subject, text, html };
}

export function createNovidadesService(deps: NovidadesDeps): NovidadesService {
  const now = deps.now ?? (() => new Date());
  let updatedAt: string | null = null;
  let error: string | null = null;
  let running: Promise<void> | null = null;

  const read = async (): Promise<Found[]> => {
    const anchor = await deps.client.page(deps.anchorId);
    const parent = anchor.ancestors.at(-1);
    const pages = parent ? watchedPages(anchor, await deps.client.children(parent.id)) : [anchor];
    const found: Found[] = [];
    for (const p of pages) {
      for (const c of await deps.client.children(p.id)) {
        found.push({ ...c, expedicao: p.title, topics: null, foundAt: now().toISOString() });
      }
    }
    // DTs keep being added to a release after it shows up: read again every time (a few requests per release).
    for (const f of found) {
      try {
        f.topics = await deps.client.topics(f.id);
      } catch (err) {
        logger.warn({ page: f.id, error: err instanceof Error ? err.message : String(err) }, 'novidades: DTs not read');
      }
    }
    return found;
  };

  const notify = async (): Promise<void> => {
    const pending = deps.store.pending();
    if (pending.length === 0) return;
    try {
      const bcc = [...new Set(deps.recipients().map((e) => e.toLowerCase()))];
      if (bcc.length === 0) throw new Error('no recipients');
      await deps.send({ bcc, ...noticeMessage(pending, deps.link) });
      deps.store.clearPending(pending.map((p) => p.id));
      logger.info({ count: pending.length, recipients: bcc.length }, 'novidades: e-mail sent');
    } catch (err) {
      logger.error({ count: pending.length, error: err instanceof Error ? err.message : String(err) }, 'novidades: e-mail not sent, will retry');
    }
  };

  const refresh = async (): Promise<void> => {
    try {
      const found = await read();
      const firstReading = !deps.store.seeded;
      deps.store.merge(found);
      updatedAt = now().toISOString();
      error = null;
      logger.info({ releases: found.length, firstReading }, 'novidades: TDN read');
    } catch (err) {
      error = TDN_DOWN;
      logger.warn({ error: err instanceof Error ? err.message : String(err) }, 'novidades: TDN read failed');
    }
    await notify();
  };

  return {
    // One reading at a time: a slow TDN must not stack readings (and duplicate e-mails).
    refresh(): Promise<void> {
      running ??= refresh().finally(() => {
        running = null;
      });
      return running;
    },

    view(): NovidadesView {
      const limit = now().getTime() - NEW_DAYS * 86_400_000;
      const items = deps.store
        .items()
        .slice(0, SHOWN)
        .map((i) => ({ ...i, nova: i.foundAt !== null && Date.parse(i.foundAt) >= limit }));
      return { updatedAt, error, items };
    },
  };
}
