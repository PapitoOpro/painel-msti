import { z } from 'zod';
import type { AbandonedOutcome, ThreeCxAbandoned } from '../types.js';

const opt = z.string().nullable().optional();

export const callLogRowSchema = z.object({
  MainCallHistoryId: z.string(),
  StartTime: z.string(),
  Direction: opt,
  CallType: opt,
  Answered: z.boolean().nullable().optional(),
  SourceCallerId: opt,
  SourceDisplayName: opt,
  DestinationDn: opt,
  DestinationCallerId: opt,
  DestinationDisplayName: opt,
  Reason: opt,
});

export type CallLogRow = z.infer<typeof callLogRowSchema>;

interface Event {
  at: string;
  agent: string;
}

/** Same number = last 10 digits (ignores dialing prefixes such as a leading 0). */
const numberKey = (n: string | null | undefined): string => (n ?? '').replace(/\D/g, '').slice(-10);
/** "Victor (1001)" -> "Victor". */
const agentName = (display: string | null | undefined): string => (display ?? '').replace(/\s*\(\d+\)$/, '').trim();
const CONTACT = /Inbound: (.+?) \((\d+)\)/;

function contactOf(segments: CallLogRow[]): string | null {
  for (const s of segments) {
    const name = s.Reason?.match(CONTACT)?.[1];
    if (name && !/^\d+$/.test(name)) return name;
  }
  return null;
}

const answeredByExtension = (segments: CallLogRow[]): CallLogRow | undefined => segments.find((s) => s.CallType === 'Extension' && s.Answered);
const ms = (iso: string): number => Date.parse(iso);
/** 3CX sends microseconds ("...49.172792Z"); browsers only promise to parse milliseconds. */
const toIso = (iso: string): string => new Date(ms(iso)).toISOString();
const earliest = (segments: CallLogRow[]): string =>
  segments.map((s) => s.StartTime).reduce((a, t) => (ms(t) < ms(a) ? t : a));
const firstOf = (events: Event[]): Event | undefined => events.reduce<Event | undefined>((a, e) => (!a || ms(e.at) < ms(a.at) ? e : a), undefined);

/** Abandoned calls in the counted queues, newest first, each with what happened after it. */
export function classifyAbandoned(rows: CallLogRow[], counted: Set<string>, ignored: Set<string>): ThreeCxAbandoned[] {
  const byCall = new Map<string, CallLogRow[]>();
  for (const r of rows) {
    const list = byCall.get(r.MainCallHistoryId) ?? [];
    list.push(r);
    byCall.set(r.MainCallHistoryId, list);
  }

  const outbound = rows
    .filter((r) => r.Direction === 'Outbound')
    .map((r) => ({ key: numberKey(r.DestinationCallerId), at: r.StartTime, agent: agentName(r.SourceDisplayName), answered: r.Answered === true }))
    .filter((o) => o.key !== '' && !ignored.has(o.agent));

  const answeredInbound: (Event & { key: string })[] = [];
  for (const segments of byCall.values()) {
    const ext = answeredByExtension(segments);
    if (!ext || ignored.has(agentName(ext.DestinationDisplayName))) continue;
    answeredInbound.push({ key: numberKey(ext.SourceCallerId), at: earliest(segments), agent: agentName(ext.DestinationDisplayName) });
  }

  const result: ThreeCxAbandoned[] = [];
  for (const segments of byCall.values()) {
    const queue = segments.find((s) => s.CallType === 'Queue' && s.DestinationDn != null && counted.has(s.DestinationDn));
    if (!queue || answeredByExtension(segments)) continue;
    const at = earliest(segments);
    const phone = queue.SourceCallerId ?? '';
    const key = numberKey(phone);
    const after = <T extends { key: string; at: string }>(list: T[]): T[] => (key === '' ? [] : list.filter((e) => e.key === key && ms(e.at) > ms(at)));

    const outs = after(outbound);
    const candidates: [AbandonedOutcome, Event | undefined][] = [
      ['retornada', firstOf(outs.filter((o) => o.answered))],
      ['clienteLigou', firstOf(after(answeredInbound))],
      ['tentou', firstOf(outs.filter((o) => !o.answered))],
    ];
    const hit = candidates.find(([, e]) => e !== undefined);
    const outcomeAt = hit?.[1]?.at;
    result.push({
      at: toIso(at),
      phone,
      contact: contactOf(segments),
      outcome: hit ? hit[0] : 'semRetorno',
      agent: hit?.[1]?.agent ?? null,
      outcomeAt: outcomeAt ? toIso(outcomeAt) : null,
    });
  }
  return result.sort((a, b) => ms(b.at) - ms(a.at));
}
