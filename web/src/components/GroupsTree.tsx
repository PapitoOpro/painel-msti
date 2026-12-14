import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { formatMinutes } from '../lib/format';
import type { ConvRef } from '../types';
import { ConversationRow } from './ConversationRow';
import { Collapse } from './ui/Collapse';

/** WhatsApp groups: shared on purpose, never counted against the deadline. Collapsed until opened. */
export function GroupsTree({ groups }: { groups: ConvRef[] }) {
  const [open, setOpen] = useState(false);
  const worst = Math.max(...groups.map((c) => c.waitingMin));
  return (
    <section className="agroup agroup--group">
      <button type="button" className="agroup__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <ChevronRight className="chev" size={16} aria-hidden="true" />
          Grupos · {groups.length}
        </span>
        <small className="agroup__tags">{worst > 0 ? `maior espera ${formatMinutes(worst)}` : 'sem espera'}</small>
      </button>
      <Collapse open={open}>
        <div className="agroup__body">
          <p className="muted">Conversas de grupo, sem atendente fixo. Não contam para o prazo.</p>
          {groups.map((c) => (
            <ConversationRow key={c.id} conv={c} />
          ))}
        </div>
      </Collapse>
    </section>
  );
}
