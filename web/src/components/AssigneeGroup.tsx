import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { formatMinutes } from '../lib/format';
import type { ConvRef } from '../types';
import { ConversationRow } from './ConversationRow';
import { Collapse } from './ui/Collapse';

export interface Group {
  assignee: string | null;
  overdue: ConvRef[];
  near: ConvRef[];
  worstMin: number;
}

/** Groups pending conversations by assignee: unassigned first (nobody owns them), then the worst wait. */
export function groupByAssignee(overdue: ConvRef[], near: ConvRef[]): Group[] {
  const map = new Map<string | null, Group>();
  const entry = (a: string | null): Group => {
    let g = map.get(a);
    if (!g) {
      g = { assignee: a, overdue: [], near: [], worstMin: 0 };
      map.set(a, g);
    }
    return g;
  };
  for (const c of overdue) entry(c.assignee).overdue.push(c);
  for (const c of near) entry(c.assignee).near.push(c);
  const groups = [...map.values()];
  for (const g of groups) g.worstMin = Math.max(...[...g.overdue, ...g.near].map((c) => c.waitingMin));
  return groups.sort((a, b) => Number(b.assignee === null) - Number(a.assignee === null) || b.worstMin - a.worstMin);
}

const defaultTag = (n: number): string => `${n} fora`;

export function AssigneeGroup({ group, overdueTag = defaultTag }: { group: Group; overdueTag?: (n: number) => string }) {
  const [open, setOpen] = useState(false);
  const name = group.assignee ?? 'Sem atendente';
  const total = group.overdue.length + group.near.length;

  return (
    <div className={`agroup${group.overdue.length ? ' agroup--bad' : ' agroup--warn'}${group.assignee === null ? ' agroup--nobody' : ''}`}>
      <button type="button" className="agroup__head" aria-expanded={open} aria-label={`grupo ${name}`} onClick={() => setOpen(!open)}>
        <span>
          <ChevronRight className="chev" size={16} aria-hidden="true" />
          {name}
        </span>
        <span className="agroup__tags">
          {group.overdue.length > 0 && <span className="tag tag--bad">{overdueTag(group.overdue.length)}</span>}
          {group.near.length > 0 && <span className="tag tag--warn">{group.near.length} perto</span>}
          <small>
            {total} {total === 1 ? 'conversa' : 'conversas'} · maior {formatMinutes(group.worstMin)}
          </small>
        </span>
      </button>
      <Collapse open={open}>
        <div className="agroup__body">
          {[...group.overdue, ...group.near].map((c) => (
            <ConversationRow key={c.id} conv={c} />
          ))}
        </div>
      </Collapse>
    </div>
  );
}
