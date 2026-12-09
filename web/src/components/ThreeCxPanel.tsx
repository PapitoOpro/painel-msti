import type { ThreeCxData } from '../types';
import { Stat } from './Stat';

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const min = Math.floor(seconds / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}`;
}

const dotClass = (status: string): string => (status === 'Disponível' ? 'dot--ok' : status === 'Ausente' ? 'dot--away' : 'dot--other');

export function ThreeCxPanel({ data }: { data: ThreeCxData }) {
  return (
    <>
      <div className="stats stats--4">
        <Stat label="Chamadas ativas" value={data.activeCalls} />
        <Stat label="Atendidas hoje" value={data.answeredToday ?? '—'} />
        <Stat label="Perdidas hoje" value={data.missedToday ?? '—'} />
        <Stat label="Na fila" value={data.queueWaiting} />
      </div>

      <h3>Chamadas em andamento</h3>
      {data.calls.length === 0 ? (
        <p className="muted">Nenhuma chamada em andamento.</p>
      ) : (
        <ul className="calls">
          {data.calls.map((c, i) => (
            <li key={i} className={`call${c.seconds >= data.longCallMin * 60 ? ' call--long' : ''}`}>
              <span>{c.agents.length > 0 ? c.agents.join(' · ') : 'Agente não identificado'}</span>
              <b>{formatDuration(c.seconds)}</b>
            </li>
          ))}
        </ul>
      )}

      {data.answeredByAgent.length > 0 && (
        <>
          <h3>Atendidas por agente</h3>
          <ul className="list">
            {data.answeredByAgent.map((a) => (
              <li key={a.name}>
                <span className="answered__name">{a.name}</span>
                <span>
                  <small>{formatDuration(a.talkSec)} em ligação · </small>
                  <b>{a.answered}</b>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Agentes · {data.agents.length}</h3>
      <ul className="agents">
        {data.agents.map((a) => (
          <li key={a.name} className="agent">
            <span className={`dot ${dotClass(a.status)}`} aria-hidden="true" />
            <span className="agent__name">{a.name}</span>
            <small>{a.status}</small>
            {a.inCall && <span className="tag tag--bad">em ligação</span>}
            {!a.queueLoggedIn && <span className="tag tag--warn">fora da fila</span>}
          </li>
        ))}
      </ul>
      {data.disconnected > 0 && <p className="muted">{data.disconnected} ramais sem telefone conectado.</p>}
    </>
  );
}
