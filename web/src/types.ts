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
  open: number;
  byResponsible: { name: string; count: number }[];
  byPriority: { priority: string; count: number }[];
}

export interface ThreeCxData {
  activeCalls: number;
  missedToday: number | null;
  queueWaiting: number;
  agents: { name: string; status: string }[];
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
