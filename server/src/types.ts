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
