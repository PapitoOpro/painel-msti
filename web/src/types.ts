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

export interface BomControleData {
  /** When the scheduled report e-mail was sent (it is generated once a day, at opening). */
  reportAt: string;
  /** Tickets not in the "Fechado" stage. */
  open: number;
  /** Tickets opened on the last day covered by the report (the day before it was sent). */
  openedLastDay: { date: string; count: number };
  byAgent: { name: string; open: number }[];
  byStage: { stage: string; count: number }[];
  byPriority: { priority: string; count: number }[];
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
