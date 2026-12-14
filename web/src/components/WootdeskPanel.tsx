import { motion } from 'motion/react';
import { shortDateTime } from '../lib/format';
import { EASE, useInstant } from '../lib/motion';
import type { AgentStatus, StatusEvent, WootdeskData } from '../types';
import { AssigneeGroup, groupByAssignee } from './AssigneeGroup';
import { ConversationRow } from './ConversationRow';
import { GroupsTree } from './GroupsTree';
import { Stat } from './Stat';

const RECENT_EVENT_MS = 5 * 60_000;

const hhmm = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const minutes = (s: number | null): string => (s === null ? '—' : `${Math.round(s / 60)} min`);
const verb = (to: AgentStatus): string => (to === 'offline' ? 'ficou OFFLINE' : to === 'busy' ? 'ficou OCUPADO' : 'voltou ONLINE');

function EventLine({ e }: { e: StatusEvent }) {
  const instant = useInstant();
  return (
    <motion.div
      className={`evt evt--${e.to}`}
      initial={instant ? false : { opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: EASE }}
    >
      <b>
        {e.name} {verb(e.to)}
      </b>{' '}
      às {hhmm(e.ts)}
    </motion.div>
  );
}

export function WootdeskPanel({ data, now = Date.now }: { data: WootdeskData; now?: () => number }) {
  const { sla } = data;
  const recent = data.statusEvents.filter((e) => now() - Date.parse(e.ts) < RECENT_EVENT_MS);
  const online = data.agentsStatus.filter((a) => a.status !== 'offline');
  const offline = data.agentsStatus.filter((a) => a.status === 'offline');

  return (
    <>
      {/* Deadline first: numbers, the overdue banner and who holds each late conversation */}
      <div className="stats stats--3">
        <Stat label="Abertas" value={data.open} />
        <Stat label="Sem atribuição" value={data.unassigned} />
        <Stat label="1ª resposta hoje" value={minutes(data.firstResponseAvgSec)} />
      </div>

      <div className={`banner ${sla.overdue.length ? 'banner--bad' : 'banner--ok'}`}>
        {sla.overdue.length ? `${sla.overdue.length} fora do prazo` : 'Tudo no prazo'}
        {sla.near.length > 0 && <small> · {sla.near.length} perto do limite</small>}
        <small> · limite {sla.limitMin} min</small>
      </div>

      {groupByAssignee(sla.overdue, sla.near).map((g) => (
        <AssigneeGroup key={g.assignee ?? '(sem atendente)'} group={g} />
      ))}

      {sla.backlog.length > 0 && (
        <section className="backlog">
          <h3>Fila antiga · {sla.backlog.length}</h3>
          <p className="muted">Aguardando resposta há mais de 1 dia útil.</p>
          {groupByAssignee(sla.backlog, []).map((g) => (
            <AssigneeGroup
              key={g.assignee ?? '(sem atendente)'}
              group={g}
              overdueTag={(n) => `${n} ${n === 1 ? 'antiga' : 'antigas'}`}
            />
          ))}
        </section>
      )}

      {sla.groups.length > 0 && <GroupsTree groups={sla.groups} />}

      {sla.outsideHours.count > 0 && (
        <section className="outside">
          <h3>Fora do horário</h3>
          <p>
            <b>{sla.outsideHours.count} a tratar</b>
            {sla.outsideHours.oldestAt && <small> · mais antiga: {shortDateTime(sla.outsideHours.oldestAt)}</small>}
          </p>
          {sla.outsideHours.conversations.map((c) => (
            <ConversationRow key={c.id} conv={c} />
          ))}
        </section>
      )}

      {/* Then the team: who is available, recent status changes, and the open count per agent */}
      <section className="team-block">
        <h3>
          Online · {online.length} de {data.agentsStatus.length}
        </h3>
        <div className="chips">
          {online.map((a) => (
            <span key={a.name} className={`chip chip--${a.status}`}>
              <span className="chip__dot" aria-hidden="true" />
              {a.name}
              {a.status === 'busy' && <small> ocupado</small>}
            </span>
          ))}
        </div>
        {offline.length > 0 && (
          <>
            <h3>Offline · {offline.length}</h3>
            <div className="chips">
              {offline.map((a) => (
                <span key={a.name} className="chip chip--offline">
                  {a.name}
                </span>
              ))}
            </div>
          </>
        )}

        {recent.length > 0 && (
          <div className="events">
            {recent.map((e) => (
              <EventLine key={`${e.name}-${e.ts}`} e={e} />
            ))}
          </div>
        )}

        {data.byAgent.length > 0 && (
          <>
            <h3>Abertas por atendente</h3>
            <ul className="list">
              {data.byAgent.map((a) => (
                <li key={a.name}>
                  <span>{a.name}</span>
                  <b>{a.open}</b>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
