import { useState } from 'react';
import type { CoordView, DeliveryId, DeliveryStatus, DeliveryView } from '../types';
import { LOAD_FAILED, monthName, useDesempenhoApi, type Props } from './Desempenho';
import { TechBar } from './TechBar';

const DELIVERY: Record<DeliveryId, string> = {
  relatorio: 'Relatório mensal',
  treinamentos: 'Treinamentos da equipe',
  implantacao: 'Prazo de implantação',
  backlog: 'Backlog reduzido',
};
const STATUS: Record<DeliveryStatus, string> = { cumprida: '✔ cumprida', nao_cumprida: '✘ não cumprida', pendente: 'pendente' };
const STATUSES = Object.keys(STATUS) as DeliveryStatus[];
const SAVE_FAILED = 'Não foi possível salvar. Tente de novo.';
const num = (n: number): string => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const DELIVERY_PCT = 12.5;
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** One line of the summary: what the part is worth and what it gives so far. */
function Part({ label, worth, got, note }: { label: string; worth: number; got: number | null; note?: string }) {
  return (
    <li className="coord__part">
      <span className="coord__part-label">{label}</span>
      <span className="coord__part-nums">
        vale {num(worth)}% · até agora {got === null ? 'sem dados agora' : `${num(got)}%`}
        {note && <span className="coord__meta"> ({note})</span>}
      </span>
      <span className="perf__bar" aria-hidden="true">
        <span className="perf__fill coord__fill" style={{ width: `${got === null ? 0 : Math.min(100, (got / worth) * 100)}%` }} />
      </span>
    </li>
  );
}
/** "AAAA-MM" of the month before `ym` (January goes to December of the previous year). */
const monthBefore = (ym: string): string => {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const day = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' });

function Delivery({ d, view, onSave }: { d: DeliveryView; view: CoordView; onSave: (id: DeliveryId, status: DeliveryStatus, obs: string) => Promise<void> }) {
  const [status, setStatus] = useState(d.status);
  const [obs, setObs] = useState(d.obs);
  const { backlog } = view;
  const current = view.month === view.months[0];
  const label = current ? 'antigos agora' : `antigos no fim de ${monthName(view.month)}`;
  return (
    <li className="coord__item">
      <div className="coord__line">
        <span className="coord__name">{DELIVERY[d.id]} (12,5%)</span>
        <span className={`coord__status--${d.status}`}>{STATUS[d.status]}</span>
        {d.by && d.at && <span className="coord__meta">· {d.by}, {day(d.at)}</span>}
      </div>
      {d.obs && <p className="coord__obs">{d.obs}</p>}
      {d.id === 'backlog' && (
        <small className="coord__meta">
          {backlog.count === null
            ? 'sem dados agora'
            : backlog.previous === null
              ? `${backlog.count} ${label} (sem dado do mês anterior)`
              : `${backlog.count} ${label} (eram ${backlog.previous} no fim de ${monthName(monthBefore(view.month))})`}
          {backlog.ajuste && ' · mês de ajuste'}
        </small>
      )}
      {view.canMark && (
        <div className="coord__form">
          {STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={s === status} onClick={() => setStatus(s)}>
              {STATUS[s]}
            </button>
          ))}
          <input type="text" maxLength={200} value={obs} aria-label={`Observação: ${DELIVERY[d.id]}`} onChange={(e) => setObs(e.target.value)} />
          <button type="button" onClick={() => void onSave(d.id, status, obs)}>
            Salvar
          </button>
        </div>
      )}
    </li>
  );
}

/** "Metas da coordenação": estimate of the coordinator's variable; partners mark the deliveries. */
export function Coordenacao({ navigate = (url) => location.assign(url) }: Props) {
  const [month, setMonth] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const url = '/api/desempenho/coordenacao' + (month ? `?mes=${month}` : '');
  const { data: view, failed } = useDesempenhoApi<CoordView>(url, '/painel/coordenacao', navigate, refresh);

  const save = async (id: DeliveryId, status: DeliveryStatus, obs: string) => {
    if (!view) return;
    try {
      const res = await fetch('/api/desempenho/coordenacao/entregas', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mes: view.month, entrega: id, status, obs }),
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      setSaveFailed(false);
      setRefresh((n) => n + 1);
    } catch {
      setSaveFailed(true);
    }
  };

  const other = view?.months.find((m) => m !== view.month);
  const done = view ? view.entregas.filter((d) => d.status === 'cumprida').length : 0;
  const delivered = DELIVERY_PCT * done;
  return (
    <>
      <TechBar current="coordenacao" />
      <div className="shell perf">
        {failed && <p className="banner banner--bad">{LOAD_FAILED}</p>}
        {view && (
          <>
            <header className="top">
              <h1>Metas da coordenação · {monthName(view.month)}</h1>
              {other && (
                <button type="button" onClick={() => { setSaveFailed(false); setMonth(other); }}>
                  Ver {monthName(other)}
                </button>
              )}
            </header>
            <section className="card">
              <ul className="coord__parts">
                <Part label="Total" worth={100} got={view.estimativa} />
                <Part
                  label="Fatia da equipe"
                  worth={50}
                  got={view.estimativa === null ? null : round1(view.estimativa - delivered)}
                  note={view.equipe.media === null ? undefined : `média do time ${num(round1(view.equipe.media))}%`}
                />
                <Part label="Entregas" worth={50} got={delivered} note={`${done} de ${view.entregas.length} cumpridas`} />
              </ul>
              <ul className="coord__list">
                {/* key includes month and server state so the row inputs restart from what was saved */}
                {view.entregas.map((d) => (
                  <Delivery key={`${view.month}:${d.id}:${d.status}:${d.obs}`} d={d} view={view} onSave={save} />
                ))}
              </ul>
              {saveFailed && <p className="coord__error" role="alert">{SAVE_FAILED}</p>}
              <small className="perf__foot">Estimativa, não é o cálculo oficial. As entregas são conferidas pelos sócios.</small>
            </section>
          </>
        )}
      </div>
    </>
  );
}
