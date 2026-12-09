import { isManager, supportPerson, type Mailbox } from '../collectors/bomcontroleMailboxes.js';
import type { ReportFetcher } from '../collectors/bomcontroleReport.js';
import type { WebTicket } from '../collectors/bomcontroleWeb.js';
import { logger } from '../logger.js';
import { evaluatePrazo, spMonth, type PrazoResult, type PrazoRules, type ToFinish } from './prazo.js';
import { parsePrazoCsv, type PrazoTicket } from './prazoCsv.js';
import type { PrazoStore } from './prazoStore.js';
import type { ReopenTracker } from './reopens.js';
import { MIN_CASES, ratio, situation, type Situation } from './status.js';
import type { WootdeskPersonStats, WootdeskStatsFetcher } from './wootdeskStats.js';

export type MetricId = 'prazo' | 'reabertura' | 'primeiraResposta' | 'satisfacao' | 'respondidas';

export interface MetricView {
  id: MetricId;
  /** Percentage with one decimal; null when unavailable or with too few cases. */
  value: number | null;
  target: number;
  kind: 'min' | 'max';
  cases: number;
  fewCases: boolean;
  situation: Situation | null;
  available: boolean;
  updatedAt: string | null;
}

export interface DesempenhoView {
  person: string;
  month: string;
  metrics: MetricView[];
  satisfacaoMedia: number | null;
  /** Guide's quality lock: with satisfaction below 4.0 the first-response goal does not count. */
  lockWarning: boolean;
  /** Metrics in "atenção" or "abaixo", worst first. */
  focus: MetricId[];
  toFinish: ToFinish[];
}

export interface TeamView {
  month: string;
  /** One per support member, by name. */
  people: DesempenhoView[];
  /** Counts of everyone summed; satisfaction average weighted by the number of answers. */
  equipe: DesempenhoView;
}

export interface ViewInputs {
  prazo: PrazoResult | null;
  reopens: number | null;
  woot: WootdeskPersonStats | null;
  prazoAt: string | null;
  wootAt: string | null;
  month: string;
}

const LOCK_BELOW = 4;
const pct = (n: number, d: number): number => (n / d) * 100;
const round1 = (n: number): number => Math.round(n * 10) / 10;

function metric(id: MetricId, target: number, kind: 'min' | 'max', part: number | null, cases: number, updatedAt: string | null): MetricView {
  const available = part !== null;
  const fewCases = available && cases < MIN_CASES;
  const raw = available && !fewCases ? pct(part, cases) : null;
  return {
    id,
    value: raw === null ? null : round1(raw),
    target,
    kind,
    cases,
    fewCases,
    situation: raw === null ? null : situation(raw, target, kind),
    available,
    updatedAt: available ? updatedAt : null,
  };
}

export function buildView(person: Mailbox, inputs: ViewInputs): DesempenhoView {
  const { prazo, reopens, woot } = inputs;
  const reopenCases = prazo && reopens !== null ? prazo.concluded + reopens : 0;
  const metrics = [
    metric('prazo', 85, 'min', prazo?.ok ?? null, prazo?.total ?? 0, inputs.prazoAt),
    metric('reabertura', 10, 'max', prazo && reopens !== null ? reopens : null, reopenCases, inputs.prazoAt),
    metric('primeiraResposta', 90, 'min', woot?.firstResponse.ok ?? null, woot?.firstResponse.total ?? 0, inputs.wootAt),
    metric('satisfacao', 85, 'min', woot?.csat.good ?? null, woot?.csat.total ?? 0, inputs.wootAt),
    metric('respondidas', 20, 'min', woot?.csat.total ?? null, woot?.csat.sent ?? 0, inputs.wootAt),
  ];
  const avg = woot?.csat.avg ?? null;
  const focus = metrics
    .filter((m) => m.situation === 'atencao' || m.situation === 'abaixo')
    .sort((a, b) => ratio(a.value!, a.target, a.kind) - ratio(b.value!, b.target, b.kind))
    .map((m) => m.id);
  return {
    person: person.name,
    month: inputs.month,
    metrics,
    satisfacaoMedia: avg,
    lockWarning: avg !== null && avg < LOCK_BELOW,
    focus,
    toFinish: prazo?.toFinish ?? [],
  };
}

export interface DesempenhoDeps {
  loadMailboxes: () => Mailbox[];
  fetchCsv: ReportFetcher;
  prazo: PrazoStore;
  reopens: ReopenTracker;
  woot: WootdeskStatsFetcher;
  rules: PrazoRules;
  closedStages: string[];
  /** Wootdesk numbers older than this (or from another month) are shown as "sem dados agora". Default 30 min. */
  staleAfterMs?: number;
  now?: () => Date;
}

export interface DesempenhoService {
  refresh(): Promise<void>;
  /** Board reading (every poll): reopens and carry-over closing, only when its ids are the report's. */
  onBoard(tickets: WebTicket[]): void;
  /** The logged-in person's numbers; null when not in support (or the register cannot be read). */
  viewFor(email: string): DesempenhoView | null;
  /** Every support member plus the team total; null unless the login is a manager. */
  teamView(email: string): TeamView | null;
}

function sumInputs(all: ViewInputs[], month: string): ViewInputs {
  const prazos = all.map((i) => i.prazo).filter((p): p is PrazoResult => p !== null);
  const woots = all.map((i) => i.woot).filter((w): w is WootdeskPersonStats => w !== null);
  const answers = woots.reduce((n, w) => n + w.csat.total, 0);
  const weighted = woots.reduce((n, w) => n + (w.csat.avg ?? 0) * w.csat.total, 0);
  const add = (f: (w: WootdeskPersonStats) => number): number => woots.reduce((n, w) => n + f(w), 0);
  return {
    prazo:
      prazos.length > 0
        ? { ok: prazos.reduce((n, p) => n + p.ok, 0), total: prazos.reduce((n, p) => n + p.total, 0), concluded: prazos.reduce((n, p) => n + p.concluded, 0), toFinish: [] }
        : null,
    reopens: all.some((i) => i.reopens !== null) ? all.reduce((n, i) => n + (i.reopens ?? 0), 0) : null,
    woot:
      woots.length > 0
        ? {
            firstResponse: { ok: add((w) => w.firstResponse.ok), total: add((w) => w.firstResponse.total) },
            csat: { good: add((w) => w.csat.good), total: answers, avg: answers > 0 ? Math.round((weighted / answers) * 100) / 100 : null, sent: add((w) => w.csat.sent) },
          }
        : null,
    prazoAt: all[0]?.prazoAt ?? null,
    wootAt: all[0]?.wootAt ?? null,
    month,
  };
}

const MATCH_MS = 60_000;
const STALE_MS = 30 * 60_000;

export function createDesempenhoService(deps: DesempenhoDeps): DesempenhoService {
  const now = deps.now ?? (() => new Date());
  const closed = new Set(deps.closedStages.map((s) => s.toLowerCase()));
  let woot: Map<string, WootdeskPersonStats> | null = null;
  let wootAt: string | null = null;

  const warn = (msg: string, err: unknown): void => logger.warn({ error: err instanceof Error ? err.message : String(err) }, msg);

  async function refreshCsv(): Promise<void> {
    const mail = await deps.fetchCsv();
    if (!mail || mail.receivedAt.toISOString() === deps.prazo.get(now()).receivedAt) return;
    const { tickets, skipped } = parsePrazoCsv(mail.csv);
    logger.info({ tickets: tickets.length, skipped }, 'desempenho: prazo report read');
    deps.prazo.update(tickets, mail.receivedAt);
    deps.reopens.observe(
      // Same "closed" rule as the board, so the two sources never disagree about a ticket in Feito.
      tickets.map((t) => ({ id: t.id, agent: t.agent, closed: closed.has(t.stage.toLowerCase()) })),
      mail.receivedAt,
    );
  }

  function inputsFor(person: Mailbox, at: Date): ViewInputs {
    const month = spMonth(at);
    const stored = deps.prazo.get(at);
    const prazo = stored.receivedAt ? evaluatePrazo(stored.tickets, stored.carryOver, person.name, at, deps.rules) : null;
    const empty: WootdeskPersonStats = { firstResponse: { ok: 0, total: 0 }, csat: { good: 0, total: 0, avg: null, sent: 0 } };
    const wootFresh =
      woot !== null && wootAt !== null && spMonth(new Date(wootAt)) === month && at.getTime() - Date.parse(wootAt) <= (deps.staleAfterMs ?? STALE_MS);
    return {
      prazo,
      reopens: prazo ? deps.reopens.count(person.name, month) : null,
      woot: wootFresh ? (woot!.get(person.wootdeskName ?? person.name) ?? empty) : null,
      prazoAt: stored.receivedAt,
      wootAt: wootFresh ? wootAt : null,
      month,
    };
  }

  return {
    async refresh() {
      try {
        await refreshCsv();
      } catch (err) {
        warn('desempenho: prazo report fetch failed', err);
      }
      try {
        woot = await deps.woot();
        wootAt = now().toISOString();
      } catch (err) {
        warn('desempenho: wootdesk stats failed', err);
      }
    },

    onBoard(tickets) {
      const at = now();
      const { tickets: month, carryOver } = deps.prazo.get(at);
      const known = new Map<number, PrazoTicket>([...carryOver, ...month].map((t) => [t.id, t]));
      // The board's ticket id is trusted as the report's CodigoTicket only when the opening time matches too.
      const same = tickets.filter((b) => {
        const k = known.get(b.id);
        return k !== undefined && Math.abs(Date.parse(k.openedAt) - Date.parse(b.openedAt)) <= MATCH_MS;
      });
      if (same.length === 0) return;
      deps.reopens.observe(
        same.map((b) => ({ id: b.id, agent: b.agent, closed: closed.has(b.stage.toLowerCase()) })),
        at,
      );
      deps.prazo.applyBoard(new Set(tickets.filter((b) => !closed.has(b.stage.toLowerCase())).map((b) => b.id)));
    },

    viewFor(email) {
      let person: Mailbox | null;
      try {
        person = supportPerson(deps.loadMailboxes(), email);
      } catch (err) {
        warn('desempenho: cannot read the support register', err);
        return null;
      }
      return person ? buildView(person, inputsFor(person, now())) : null;
    },

    teamView(email) {
      let mailboxes: Mailbox[];
      try {
        mailboxes = deps.loadMailboxes();
        if (!isManager(mailboxes, email)) return null;
      } catch (err) {
        warn('desempenho: cannot read the support register', err);
        return null;
      }
      const at = now();
      const support = mailboxes.filter((m) => m.suporte).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      const inputs = support.map((m) => inputsFor(m, at));
      const month = spMonth(at);
      const team: Mailbox = { email: '', pass: '', name: 'Equipe', role: 'apoio', suporte: false, gestor: false, coordenador: false, socio: false };
      return {
        month,
        people: support.map((m, i) => buildView(m, inputs[i]!)),
        equipe: buildView(team, sumInputs(inputs, month)),
      };
    },
  };
}
