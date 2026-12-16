export type SourceId = 'wootdesk' | 'bomcontrole' | 'threecx';

export interface SourceState<T> {
  status: 'ok' | 'down' | 'disabled';
  data: T | null;
  updatedAt: string | null;
  error?: string;
}

export type AgentStatus = 'online' | 'busy' | 'offline';

export interface StatusEvent {
  name: string;
  from: AgentStatus;
  to: AgentStatus;
  ts: string;
}

export interface ConvRef {
  id: number;
  contact: string | null;
  assignee: string | null;
  waitingMin: number;
}

export interface WootdeskSla {
  limitMin: number;
  overdue: ConvRef[];
  near: ConvRef[];
  /** Waiting longer than one business day: old queue, kept out of the overdue banner. */
  backlog: ConvRef[];
  /** WhatsApp groups: shared on purpose without an assignee, never counted against the deadline. */
  groups: ConvRef[];
  outsideHours: { count: number; oldestAt: string | null; conversations: ConvRef[] };
}

export interface WootdeskData {
  open: number;
  unassigned: number;
  firstResponseAvgSec: number | null;
  byAgent: { name: string; open: number }[];
  agentsStatus: { name: string; status: AgentStatus }[];
  statusEvents: StatusEvent[];
  sla: WootdeskSla;
}

export type PeriodId = 'today' | 'yesterday' | 'week' | 'month';

export interface BomControlePeriod {
  /** First and last day covered, YYYY-MM-DD, both inclusive. */
  from: string;
  to: string;
  /** Tickets created in the period. */
  opened: number;
  /** Tickets that reached a closed stage in the period. */
  closed: number;
  byAgent: { name: string; opened: number; closed: number }[];
}

export interface BomControleData {
  /** Newest ticket notification seen. */
  lastEventAt: string | null;
  /** When the scheduled report the numbers start from was e-mailed; null when none was found yet. */
  reportAt: string | null;
  /** When the numbers were read straight from the Bom Controle board; null when only report and e-mails were available. */
  liveAt: string | null;
  /** Known tickets not in a closed stage. */
  open: number;
  /** Activity per period (São Paulo days), so the panel can switch period without asking the server. */
  periods: Record<PeriodId, BomControlePeriod>;
  byAgent: { name: string; open: number }[];
  byStage: { stage: string; count: number }[];
  /** One row per technician: every ticket they hold that is not archived ("Fechado"), by stage. */
  agents: { name: string; stages: { stage: string; count: number }[] }[];
  /** Tickets in a closed stage other than "Fechado" (e.g. Feito, Pago): finished, waiting to be archived. */
  finished: { stage: string; count: number }[];
  /** Ticket numbers behind the counts above, newest first, for the panel to list on click. */
  ticketIds: BomControleTicketIds;
}

export interface TicketIdsInPeriod {
  opened: number[];
  closed: number[];
}

/** Tickets known only from the scheduled report have no number, so a list can be shorter than its count. */
export interface BomControleTicketIds {
  open: number[];
  finished: number[];
  /** Technician → stage → numbers: the same tickets as `agents`. */
  byAgentStage: Record<string, Record<string, number[]>>;
  periods: Record<PeriodId, TicketIdsInPeriod & { byAgent: Record<string, TicketIdsInPeriod> }>;
}

export interface ThreeCxAgent {
  name: string;
  /** Portuguese label for the 3CX presence profile (Disponível, Ausente, ...). */
  status: string;
  inCall: boolean;
  queueLoggedIn: boolean;
}

export interface ThreeCxCall {
  /** Internal agents on the call. Empty when no known agent is on it. Phone numbers are never included. */
  agents: string[];
  seconds: number;
}

export interface ThreeCxAnswered {
  name: string;
  answered: number;
  talkSec: number;
}

export type AbandonedOutcome = 'retornada' | 'clienteLigou' | 'tentou' | 'semRetorno';

export interface ThreeCxAbandoned {
  /** ISO time the abandoned call started. */
  at: string;
  /** Caller number as 3CX gives it (SourceCallerId). */
  phone: string;
  /** Contact name from the 3CX phonebook; null when unknown. */
  contact: string | null;
  outcome: AbandonedOutcome;
  /** Agent behind the outcome, without "(ramal)"; null for semRetorno. */
  agent: string | null;
  /** ISO time of that outcome call; null for semRetorno. */
  outcomeAt: string | null;
}

export interface ThreeCxData {
  activeCalls: number;
  missedToday: number | null;
  /** Calls answered today in the counted queues. null when the report is unavailable. */
  answeredToday: number | null;
  /** Per agent, today, counted queues only. Empty when the report is unavailable. */
  answeredByAgent: ThreeCxAnswered[];
  queueWaiting: number;
  longCallMin: number;
  /** Enabled extensions without a connected phone/softphone. */
  disconnected: number;
  agents: ThreeCxAgent[];
  calls: ThreeCxCall[];
  /** Today's abandoned calls in the counted queues, newest first. Carries phone numbers. null when the call log is unavailable. */
  abandonedToday: ThreeCxAbandoned[] | null;
}

export interface ChatMessage {
  out: boolean;
  who: string;
  ts: number;
  text: string;
}

export interface Collector<T> {
  id: SourceId;
  collect(): Promise<T>;
}

export interface Snapshot {
  wootdesk: SourceState<WootdeskData>;
  bomcontrole: SourceState<BomControleData>;
  threecx: SourceState<ThreeCxData>;
}

export type Situation = 'atingida' | 'quase' | 'atencao' | 'abaixo';
export type MetricId = 'prazo' | 'reabertura' | 'primeiraResposta' | 'satisfacao' | 'respondidas';

/** Same shape as the server's DesempenhoView (server/src/desempenho/service.ts). */
export interface MetricView {
  id: MetricId;
  value: number | null;
  target: number;
  kind: 'min' | 'max';
  cases: number;
  fewCases: boolean;
  situation: Situation | null;
  available: boolean;
  updatedAt: string | null;
}

export interface ToFinish {
  id: number;
  priority: string;
  overdueMin: number;
  dueToday: boolean;
}

export interface DesempenhoView {
  person: string;
  month: string;
  metrics: MetricView[];
  satisfacaoMedia: number | null;
  lockWarning: boolean;
  focus: MetricId[];
  toFinish: ToFinish[];
}

export interface TeamView {
  month: string;
  people: DesempenhoView[];
  equipe: DesempenhoView;
  /** Estimated variable per person name; null = "sem dados agora". */
  variavel: Record<string, VariableEstimate | null>;
  mediaVariavel: number | null;
}

export type PillarId = 'chamados' | 'satisfacao' | 'atendimento' | 'qualidade';

export interface PillarView {
  id: PillarId;
  weight: number;
  paid: number;
  fewCases: boolean;
  pending: boolean;
  locked: boolean;
}

export interface VariableEstimate {
  percent: number;
  pillars: PillarView[];
}

export type DeliveryId = 'relatorio' | 'treinamentos' | 'implantacao' | 'backlog';
export type DeliveryStatus = 'cumprida' | 'nao_cumprida' | 'pendente';

export interface DeliveryView {
  id: DeliveryId;
  status: DeliveryStatus;
  obs: string;
  by: string | null;
  at: string | null;
}

/** Same shape as the server's CoordView (server/src/desempenho/service.ts). */
export interface CoordView {
  month: string;
  /** [current, previous]. */
  months: string[];
  equipe: { media: number | null; at: string | null };
  entregas: DeliveryView[];
  backlog: { count: number | null; at: string | null; previous: number | null; ajuste: boolean };
  estimativa: number | null;
  pendente: number;
  canMark: boolean;
  /** Partner on the closed (previous) month: may send the closing to finance. */
  canSend: boolean;
  envio: { by: string; at: string } | null;
  /** Month predates the panel recording the team: the closing goes with the deliveries only. */
  envioSemEquipe: boolean;
}

/** /api/cadastro: one person of the team registry (the mailbox password never comes back). */
export interface PessoaView {
  email: string;
  name: string;
  role: 'tecnico' | 'apoio';
  suporte: boolean;
  gestor: boolean;
  coordenador: boolean;
  socio: boolean;
  wootdeskName?: string;
  temSenha: boolean;
}

/** Body of PUT /api/cadastro/:email (POST adds `email`). Empty pass keeps the current one. */
export interface PessoaInput {
  name: string;
  role: 'tecnico' | 'apoio';
  suporte: boolean;
  gestor: boolean;
  coordenador: boolean;
  socio: boolean;
  wootdeskName?: string;
  pass?: string;
  limparSenha?: boolean;
}

/** One TOTVS release page from TDN (GET /api/novidades). */
export interface Novidade {
  id: string;
  title: string;
  expedicao: string;
  when: string;
  url: string;
  /** The release's DTs (new features and fixes), each with its TDN page. */
  topics: { kind: string; title: string; url: string }[];
  foundAt: string | null;
  /** Found by the panel in the last 7 days. */
  nova: boolean;
}

export interface NovidadesView {
  updatedAt: string | null;
  error: string | null;
  items: Novidade[];
}
