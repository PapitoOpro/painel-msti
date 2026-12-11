import { isCoordinator, isManager, isPartner, supportPerson, type Mailbox } from '../collectors/bomcontroleMailboxes.js';
import type { ReportFetcher } from '../collectors/bomcontroleReport.js';
import type { WebTicket } from '../collectors/bomcontroleWeb.js';
import { logger } from '../logger.js';
import { countBacklog } from './backlog.js';
import { createHash } from 'node:crypto';
import { buildFechamentoMail, type FechamentoData, type FechamentoMail } from './fechamento.js';
import { DELIVERY_IDS, DELIVERY_STATUSES, type CoordStore, type DeliveryId, type DeliveryStatus, type TeamMetas } from './coordStore.js';
import { evaluatePrazo, isProject, spMonth, type PrazoResult, type PrazoRules, type ToFinish } from './prazo.js';
import { parsePrazoCsv, type PrazoTicket } from './prazoCsv.js';
import type { PrazoStore } from './prazoStore.js';
import type { ReopenTracker } from './reopens.js';
import { MIN_CASES, ratio, situation, type Situation } from './status.js';
import { estimateVariable, teamAverage, type VariableEstimate } from './variavel.js';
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
  /** Estimated variable per support member, by name; null = "sem dados agora". */
  variavel: Record<string, VariableEstimate | null>;
  /** Average of the estimates that exist; null when none. */
  mediaVariavel: number | null;
}

export interface DeliveryView {
  id: DeliveryId;
  status: DeliveryStatus;
  obs: string;
  /** Partner's name from the register (the e-mail when no longer listed). */
  by: string | null;
  at: string | null;
}

export interface CoordView {
  month: string;
  /** [current, previous]. */
  months: string[];
  equipe: { media: number | null; at: string | null };
  /** In DELIVERY_IDS order. */
  entregas: DeliveryView[];
  backlog: { count: number | null; at: string | null; previous: number | null; ajuste: boolean };
  estimativa: number | null;
  pendente: number;
  canMark: boolean;
  /** Only partners, only on the closed (previous) month, only when the panel can send e-mail. */
  canSend: boolean;
  /** Last closing sent to finance for this month (by = sender's name). */
  envio: { by: string; at: string } | null;
  /** No team average and the month predates TEAM_RECORDED_SINCE: the closing goes with the deliveries only. */
  envioSemEquipe: boolean;
}

export interface FechamentoMessage {
  to: string;
  cc?: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}

/** First month the panel recorded the support team; closed months before it may go to finance without the team. */
export const TEAM_RECORDED_SINCE = '2026-12';

export type SendResult = 'ok' | 'forbidden' | 'sem_equipe' | 'entregas_pendentes' | 'previa_desatualizada';

export interface MarkInput {
  month: string;
  id: DeliveryId;
  status: DeliveryStatus;
  obs: string;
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
    lockWarning: avg !== null && avg < LOCK_BELOW && (woot?.csat.total ?? 0) >= MIN_CASES,
    focus,
    toFinish: prazo?.toFinish ?? [],
  };
}

export interface DesempenhoDeps {
  loadMailboxes: () => Mailbox[];
  fetchCsv: ReportFetcher;
  prazo: PrazoStore;
  reopens: ReopenTracker;
  coord: CoordStore;
  woot: WootdeskStatsFetcher;
  rules: PrazoRules;
  closedStages: string[];
  /** Wootdesk numbers older than this (or from another month) are shown as "sem dados agora". Default 30 min. */
  staleAfterMs?: number;
  /** Monthly closing e-mail to finance; without it the button does not show. */
  fechamento?: { to: string; send: (msg: FechamentoMessage) => Promise<void> };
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
  /** Coordinator goals; null unless the login is the coordinator or a partner. Other months fall back to the current one. */
  coordView(email: string, month?: string): CoordView | null;
  /** Only partners mark deliveries, for the current or previous month. */
  markDelivery(email: string, input: MarkInput): 'ok' | 'forbidden' | 'invalid';
  /** Partners send the closed month (the previous one) to finance; a send failure throws. */
  /** `versao` comes from the preview the partner saw; a different closing now is refused as 'previa_desatualizada'. */
  sendFechamento(email: string, versao: string): Promise<SendResult>;
  /** The e-mail sendFechamento would send now, without sending or recording anything. */
  previewFechamento(email: string): FechamentoPreview | Exclude<SendResult, 'ok' | 'previa_desatualizada'>;
}

export interface FechamentoPreview {
  to: string;
  cc: string | null;
  subject: string;
  html: string;
  /** Fingerprint of the closing's content (not of the send time); the send must echo it. */
  versao: string;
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
const OBS_MAX = 200;
const COORD_TEAM_WEIGHT = 0.5;
const DELIVERY_PCT = 12.5;
const STATUSES: readonly string[] = DELIVERY_STATUSES;

/** "2027-01" → "2026-12". */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function validMark(input: MarkInput, months: string[]): boolean {
  return (
    months.includes(input.month) &&
    (DELIVERY_IDS as readonly string[]).includes(input.id) &&
    STATUSES.includes(input.status) &&
    typeof input.obs === 'string' &&
    input.obs.length <= OBS_MAX &&
    !/[\r\n]/.test(input.obs)
  );
}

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

  /** Support members' views and estimated variable at `at`; shared by the team screen, the archive and the coordinator. */
  function teamEstimates(
    mailboxes: Mailbox[],
    at: Date,
  ): { inputs: ViewInputs[]; people: DesempenhoView[]; variavel: Record<string, VariableEstimate | null>; media: number | null } {
    const support = mailboxes.filter((m) => m.suporte).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const inputs = support.map((m) => inputsFor(m, at));
    const people = support.map((m, i) => buildView(m, inputs[i]!));
    const variavel: Record<string, VariableEstimate | null> = {};
    for (const v of people) variavel[v.person] = estimateVariable(v);
    return { inputs, people, variavel, media: teamAverage(Object.values(variavel)) };
  }

  /** Checks and builds the closing e-mail; the preview and the send share it so what is shown is what goes. */
  function prepareFechamento(email: string):
    | Exclude<SendResult, 'ok' | 'previa_desatualizada'>
    | { mail: FechamentoMail; versao: string; to: string; cc: string | undefined; by: string; month: string; at: Date; send: NonNullable<DesempenhoDeps['fechamento']>['send'] } {
    const fechamento = deps.fechamento;
    const roles = coordRoles(email);
    if (!fechamento || !roles?.partner || roles.coordinator) return 'forbidden';
    const month = previousMonth(spMonth(now()));
    const view = service.coordView(email, month)!;
    if (view.equipe.media === null && !view.envioSemEquipe) return 'sem_equipe';
    if (view.entregas.some((e) => e.status === 'pendente')) return 'entregas_pendentes';
    const { mailboxes } = roles;
    const by = email.toLowerCase();
    const sender = mailboxes.find((m) => m.email === by)?.name ?? by;
    const pessoas = Object.entries(deps.coord.month(month).equipe?.pessoas ?? {})
      .map(([name, percent]) => ({ name, percent }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const entregasPct = round1(DELIVERY_PCT * view.entregas.filter((e) => e.status === 'cumprida').length);
    const at = now();
    const data: FechamentoData = {
      month,
      pessoas,
      media: view.equipe.media,
      coordenador: mailboxes.find((m) => m.coordenador)?.name ?? null,
      fatiaEquipe: view.estimativa === null ? null : round1(view.estimativa - entregasPct),
      entregas: view.entregas.map(({ id, status, obs }) => ({ id, status, obs })),
      entregasPct,
      totalCoord: view.estimativa,
      sentBy: sender,
      sentAt: at,
      metas: deps.coord.month(month).equipe?.metas ?? null,
    };
    const mail = buildFechamentoMail(data);
    const { sentAt: _changesEveryMinute, ...content } = data;
    const versao = createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 16);
    const to = fechamento.to.toLowerCase();
    return { mail, versao, to, cc: by !== to ? by : undefined, by, month, at, send: fechamento.send };
  }

  /** The register and this login's coordination roles; null when the register cannot be read (callers fail closed). */
  function coordRoles(email: string): { mailboxes: Mailbox[]; partner: boolean; coordinator: boolean } | null {
    try {
      const mailboxes = deps.loadMailboxes();
      return { mailboxes, partner: isPartner(mailboxes, email), coordinator: isCoordinator(mailboxes, email) };
    } catch (err) {
      warn('desempenho: cannot read the support register', err);
      return null;
    }
  }

  const service: DesempenhoService = {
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
      try {
        const at = now();
        const { variavel, media, people } = teamEstimates(deps.loadMailboxes(), at);
        // The last value recorded is the month's final one: a source outage must not erase it.
        if (media !== null) {
          const pessoas = Object.fromEntries(Object.entries(variavel).map(([name, e]) => [name, e?.percent ?? null]));
          const metas: TeamMetas = Object.fromEntries(
            people.map((v) => [v.person, Object.fromEntries(v.metrics.map((m) => [m.id, { value: m.value, situation: m.situation, fewCases: m.fewCases }]))]),
          );
          deps.coord.recordTeam(spMonth(at), media, pessoas, at, metas);
        }
      } catch (err) {
        warn('desempenho: cannot record the team average', err);
      }
    },

    onBoard(tickets) {
      const at = now();
      const { tickets: month, carryOver } = deps.prazo.get(at);
      try {
        const projectIds = new Set([...carryOver, ...month].filter((t) => isProject(t.type, deps.rules.projectTypes)).map((t) => t.id));
        deps.coord.recordBacklog(spMonth(at), countBacklog(tickets, projectIds, deps.closedStages, at), at);
      } catch (err) {
        warn('desempenho: cannot record the backlog', err);
      }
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
      const { inputs, people, variavel, media } = teamEstimates(mailboxes, at);
      const month = spMonth(at);
      const team: Mailbox = { email: '', pass: '', name: 'Equipe', role: 'apoio', suporte: false, gestor: false, coordenador: false, socio: false };
      return {
        month,
        people,
        equipe: buildView(team, sumInputs(inputs, month)),
        variavel,
        mediaVariavel: media,
      };
    },

    coordView(email, month) {
      const roles = coordRoles(email);
      if (!roles || (!roles.partner && !roles.coordinator)) return null;
      const { mailboxes } = roles;
      // Nobody measures their own bonus: a coordinator who is also a partner cannot mark.
      const canMark = roles.partner && !roles.coordinator;
      const at = now();
      const current = spMonth(at);
      const months = [current, previousMonth(current)];
      const shown = month !== undefined && months.includes(month) ? month : current;
      const stored = deps.coord.month(shown);
      const equipe =
        shown === current
          ? { media: teamEstimates(mailboxes, at).media, at: at.toISOString() }
          : { media: stored.equipe?.media ?? null, at: stored.equipe?.at ?? null };
      const nameOf = (by: string): string => mailboxes.find((m) => m.email === by.toLowerCase())?.name ?? by;
      const entregas = DELIVERY_IDS.map((id): DeliveryView => {
        const d = stored.entregas[id];
        return { id, status: d.status, obs: d.obs, by: d.by === null ? null : nameOf(d.by), at: d.at };
      });
      const count = (s: DeliveryStatus): number => entregas.filter((e) => e.status === s).length;
      return {
        month: shown,
        months,
        equipe,
        entregas,
        backlog: {
          count: stored.backlog?.count ?? null,
          at: stored.backlog?.at ?? null,
          previous: deps.coord.month(previousMonth(shown)).backlog?.count ?? null,
          ajuste: shown.endsWith('-01'),
        },
        estimativa: equipe.media === null ? null : round1(COORD_TEAM_WEIGHT * equipe.media + DELIVERY_PCT * count('cumprida')),
        pendente: round1(DELIVERY_PCT * count('pendente')),
        canMark,
        canSend: canMark && deps.fechamento !== undefined && shown === months[1],
        envio: stored.envio && { by: nameOf(stored.envio.by), at: stored.envio.at },
        envioSemEquipe: equipe.media === null && shown < TEAM_RECORDED_SINCE,
      };
    },

    previewFechamento(email) {
      const p = prepareFechamento(email);
      if (typeof p === 'string') return p;
      return { to: p.to, cc: p.cc ?? null, subject: p.mail.subject, html: p.mail.html, versao: p.versao };
    },

    async sendFechamento(email, versao) {
      const p = prepareFechamento(email);
      if (typeof p === 'string') return p;
      if (p.versao !== versao) return 'previa_desatualizada';
      await p.send({ to: p.to, ...(p.cc ? { cc: p.cc, replyTo: p.cc } : {}), ...p.mail });
      // Never the content: names, percentages and notes stay out of the logs.
      logger.info({ by: p.by, month: p.month }, 'desempenho: closing sent to finance');
      try {
        deps.coord.recordSent(p.month, p.by, p.at);
      } catch (err) {
        warn('desempenho: closing sent but not recorded', err);
      }
      return 'ok';
    },

    markDelivery(email, input) {
      // Fail closed, and before looking at the input: only partners mark (a coordinator who is also a manager does not).
      const roles = coordRoles(email);
      if (!roles?.partner || roles.coordinator) return 'forbidden';
      const at = now();
      const current = spMonth(at);
      if (!validMark(input, [current, previousMonth(current)])) return 'invalid';
      const by = email.toLowerCase();
      // A save failure propagates: the partner must see "Não foi possível salvar", not a false 'ok'.
      deps.coord.mark(input.month, input.id, input.status, input.obs.trim(), by, at);
      // Never the note: it is free text.
      logger.info({ by, month: input.month, id: input.id, status: input.status }, 'desempenho: delivery marked');
      return 'ok';
    },
  };
  return service;
}
