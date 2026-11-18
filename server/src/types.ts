export type SourceId = 'wootdesk' | 'bomcontrole' | 'threecx';

export interface SourceState<T> {
  status: 'ok' | 'down' | 'disabled';
  data: T | null;
  updatedAt: string | null;
  error?: string;
}

export interface WootdeskData {
  open: number;
  unassigned: number;
  firstResponseAvgSec: number | null;
  byAgent: { name: string; open: number }[];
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

export interface Collector<T> {
  id: SourceId;
  collect(): Promise<T>;
}

export interface Snapshot {
  wootdesk: SourceState<WootdeskData>;
  bomcontrole: SourceState<BomControleData>;
  threecx: SourceState<ThreeCxData>;
}
