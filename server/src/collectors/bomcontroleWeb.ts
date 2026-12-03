import { chromium, type Browser, type Page } from 'playwright-core';
import { logger } from '../logger.js';

/** One ticket as the Service Desk board shows it. Only what the panel counts: no title, client or description. */
export interface WebTicket {
  id: number;
  agent: string | null;
  stage: string;
  openedAt: string;
  /** Last change; for tickets in a closed stage this is when they were closed. */
  updatedAt: string;
}

export interface WebTicketFetcher {
  (): Promise<WebTicket[]>;
  close(): Promise<void>;
}

export interface WebConfig {
  user: string;
  pass: string;
  /** Browser executable; the installed Chrome is used when empty. */
  chromePath?: string;
  /** Needed when the browser runs as root or in a container. */
  noSandbox?: boolean;
  /** How far back closed tickets are read (they are thousands; only the periods shown need them). */
  closedDays?: number;
}

const LOGIN_URL = 'https://new.bomcontrole.com.br/login';
const BOARD_URL = 'https://new.bomcontrole.com.br/service-desk/tickets';
const API = 'https://apinew.bomcontrole.com.br/api/Ticket/PesquisarPorEtapas';
/** "All agents" in the board's own filter menu (1 = mine + followed, 2 = mine + unassigned). */
const ALL_AGENTS = 3;
const SP_OFFSET_MS = 3 * 3_600_000;

interface EtapaRow {
  NomeEtapa: string;
  TotalTicketsEtapa: number;
  Tickets: { Id: number; NomeAgente: string | null; DataAbertura: string; DataAtualizacao: string }[];
}

/** The API sends São Paulo wall-clock times without a zone. */
function spToIso(local: string): string {
  const [date, time = '00:00:00'] = local.split('T');
  return new Date(Date.parse(`${date}T${time.slice(0, 8)}Z`) + SP_OFFSET_MS).toISOString();
}

export function ticketsFromEtapas(rows: EtapaRow[]): WebTicket[] {
  return rows.flatMap((e) =>
    e.Tickets.map((t) => ({ id: t.Id, agent: t.NomeAgente?.trim() || null, stage: e.NomeEtapa, openedAt: spToIso(t.DataAbertura), updatedAt: spToIso(t.DataAtualizacao) })),
  );
}

const day = (d: Date): string => d.toISOString().slice(0, 10);

/** Runs inside the page: the app's own $http adds the session's credentials. */
async function queryBoard(page: Page, params: { from: string; to: string; pageNumber: number }): Promise<EtapaRow[]> {
  return page.evaluate(
    async ({ api, tipo, from, to, pageNumber }) => {
      const $http = (window as unknown as { angular: { element: (e: Element) => { injector: () => { get: (n: string) => { get: (u: string, c: unknown) => Promise<{ data: unknown }> } } } } }).angular
        .element(document.body)
        .injector()
        .get('$http');
      const r = await $http.get(api, {
        params: {
          'request.tipo': tipo,
          'request.paginacao.itensPorPagina': 500,
          'request.paginacao.numeroDaPagina': pageNumber,
          'request.periodo.inicial': `${from}T00:00:00`,
          'request.periodo.final': `${to}T23:59:59`,
          'request.idFluxo': 1,
        },
      });
      return r.data as EtapaRow[];
    },
    { api: API, tipo: ALL_AGENTS, ...params },
  );
}

/**
 * Reads the Service Desk board through a headless browser logged in as a regular user (Bom Controle offers no API
 * for it). One session is kept open; it logs in again when the session has expired.
 */
export function createWebTicketFetcher(cfg: WebConfig): WebTicketFetcher {
  let browser: Browser | null = null;
  let page: Page | null = null;

  const open = async (): Promise<Page> => {
    if (page && !page.isClosed()) return page;
    browser ??= await chromium.launch({
      headless: true,
      ...(cfg.chromePath ? { executablePath: cfg.chromePath } : { channel: 'chrome' }),
      ...(cfg.noSandbox ? { args: ['--no-sandbox'] } : {}),
    });
    page = await browser.newPage();
    return page;
  };

  const login = async (p: Page): Promise<void> => {
    await p.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
    await p.getByRole('textbox', { name: 'E-mail' }).fill(cfg.user);
    await p.getByRole('button', { name: 'Avançar' }).click();
    await p.getByRole('textbox', { name: 'Senha' }).fill(cfg.pass);
    await p.getByRole('button', { name: 'Entrar' }).click();
    await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
    await p.goto(BOARD_URL, { waitUntil: 'networkidle' });
  };

  const readAll = async (p: Page): Promise<WebTicket[]> => {
    const today = new Date(Date.now() - SP_OFFSET_MS);
    const to = day(new Date(today.getTime() + 365 * 86_400_000));
    const byId = new Map<number, WebTicket>();
    const add = (rows: EtapaRow[]): void => ticketsFromEtapas(rows).forEach((t) => byId.set(t.id, t));

    // Every ticket still in the flow (Fechado is history and has thousands: handled below).
    add((await queryBoard(p, { from: '2020-01-01', to, pageNumber: 1 })).filter((e) => e.NomeEtapa !== 'Fechado'));

    // Closed tickets of the window the periods cover, page by page.
    const from = day(new Date(today.getTime() - (cfg.closedDays ?? 35) * 86_400_000));
    for (let pageNumber = 1; pageNumber <= 20; pageNumber++) {
      const closed = (await queryBoard(p, { from, to, pageNumber })).find((e) => e.NomeEtapa === 'Fechado');
      if (!closed || closed.Tickets.length === 0) break;
      const before = byId.size;
      add([closed]);
      if (byId.size === before || [...byId.values()].filter((t) => t.stage === 'Fechado').length >= closed.TotalTicketsEtapa) break;
    }
    return [...byId.values()];
  };

  const fetcher = (async (): Promise<WebTicket[]> => {
    const p = await open();
    const ready = !p.url().includes('/login') && p.url().startsWith('https://new.bomcontrole.com.br/');
    try {
      if (!ready) await login(p);
      return await readAll(p);
    } catch (first) {
      // Most likely an expired session: one fresh login, then give up.
      logger.warn({ error: first instanceof Error ? first.message : String(first) }, 'bomcontrole web read failed, logging in again');
      await login(p);
      return readAll(p);
    }
  }) as WebTicketFetcher;

  fetcher.close = async (): Promise<void> => {
    await browser?.close().catch(() => undefined);
    browser = null;
    page = null;
  };
  return fetcher;
}
