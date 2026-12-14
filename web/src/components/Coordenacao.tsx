import { useState } from 'react';
import type { CoordView, DeliveryId, DeliveryStatus, DeliveryView } from '../types';
import { LOAD_FAILED, monthName, useDesempenhoApi, type Props } from './Desempenho';
import { TechBar } from './TechBar';
import { Bar } from './ui/Bar';
import { Reveal } from './ui/Reveal';
import { PageSkeleton } from './ui/Skeleton';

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
function Part({ label, worth, got, note, index }: { label: string; worth: number; got: number | null; note?: string; index: number }) {
  return (
    <li className="coord__part">
      <span className="coord__part-label">{label}</span>
      <span className="coord__part-nums">
        vale {num(worth)}% · até agora {got === null ? 'sem dados agora' : `${num(got)}%`}
        {note && <span className="coord__meta"> ({note})</span>}
      </span>
      <Bar percent={got === null ? 0 : (got / worth) * 100} fillClass="coord__fill" delay={0.15 + index * 0.08} />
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
  const changed = status !== d.status || obs !== d.obs;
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
          <div className="seg" role="group" aria-label={`Situação: ${DELIVERY[d.id]}`}>
            {STATUSES.map((s) => (
              <button key={s} type="button" className={`seg__opt seg__opt--${s}`} aria-pressed={s === status} onClick={() => setStatus(s)}>
                {STATUS[s]}
              </button>
            ))}
          </div>
          <input type="text" maxLength={200} value={obs} placeholder="Observação (opcional)" aria-label={`Observação: ${DELIVERY[d.id]}`} onChange={(e) => setObs(e.target.value)} />
          {changed && (
            <button type="button" className="btn btn--primary" onClick={() => void onSave(d.id, status, obs)}>
              Salvar
            </button>
          )}
        </div>
      )}
    </li>
  );
}

const SEND_ERROR: Record<string, string> = {
  entregas_pendentes: 'Ainda há entregas pendentes neste mês.',
  sem_equipe: 'Sem a média da equipe guardada para este mês.',
  forbidden: 'Você não pode enviar o fechamento.',
  previa_desatualizada: 'O fechamento mudou desde a prévia. Abra a prévia de novo.',
};
const SEND_FAILED = 'Não foi possível enviar. Tente de novo.';
const SEM_EQUIPE_NOTE = 'O painel não guardou os números da equipe neste mês: o e-mail vai só com as entregas da coordenação.';
const when = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

interface Preview {
  to: string;
  cc: string | null;
  subject: string;
  html: string;
  versao: string;
}

const errorOf = async (res: Response): Promise<string> => {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return (body.error && SEND_ERROR[body.error]) ?? SEND_FAILED;
};

/** Partners preview, then send, the closed month's percentages (team per goal and coordination) to finance. */
function Fechamento({ view, onSent }: { view: CoordView; onSent: () => void }) {
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const pendentes = view.entregas.filter((d) => d.status === 'pendente').length;
  const blocked =
    view.equipe.media === null && !view.envioSemEquipe
      ? SEND_ERROR.sem_equipe
      : pendentes > 0
        ? `Marque ${pendentes === 1 ? 'a entrega pendente' : `as ${pendentes} entregas pendentes`} antes de enviar.`
        : null;

  const openPreview = async () => {
    setSending(true);
    setResult(null);
    try {
      const res = await fetch('/api/desempenho/coordenacao/fechamento/preview', { credentials: 'same-origin' });
      if (res.ok) setPreview((await res.json()) as Preview);
      else setResult({ ok: false, msg: await errorOf(res) });
    } catch {
      setResult({ ok: false, msg: SEND_FAILED });
    } finally {
      setSending(false);
    }
  };

  const send = async (versao: string) => {
    setSending(true);
    setResult(null);
    try {
      const res = await fetch('/api/desempenho/coordenacao/fechamento', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ versao }),
      });
      if (res.ok) {
        setPreview(null);
        setResult({ ok: true, msg: 'Enviado ao financeiro.' });
        onSent();
      } else {
        // a refused send leaves nothing to confirm: the partner opens a fresh preview
        setPreview(null);
        setResult({ ok: false, msg: await errorOf(res) });
      }
    } catch {
      setResult({ ok: false, msg: SEND_FAILED });
    } finally {
      setSending(false);
    }
  };

  return (
    <Reveal as="section" index={1} className="card coord__send" aria-label="Fechamento ao financeiro">
      <h2>Fechamento ao financeiro</h2>
      <p className="coord__meta">Envia por e-mail as porcentagens de {monthName(view.month)}: cada técnico, a média da equipe e a coordenação.</p>
      {view.envio && (
        <p className="coord__meta">
          Enviado por {view.envio.by} em {when(view.envio.at)}.
        </p>
      )}
      {view.envioSemEquipe && <p className="coord__meta">{SEM_EQUIPE_NOTE}</p>}
      {blocked && <p className="coord__meta">{blocked}</p>}
      {preview ? (
        <div className="coord__preview">
          <p className="coord__meta">
            Para: {preview.to}
            {preview.cc ? ` · cópia: ${preview.cc}` : ''}
          </p>
          <p className="coord__meta">Assunto: {preview.subject}</p>
          {view.envio && (
            <p className="coord__meta">
              Já enviado por {view.envio.by} em {when(view.envio.at)}; confirmar envia de novo.
            </p>
          )}
          <iframe title="Prévia do e-mail" sandbox="" srcDoc={preview.html} className="coord__preview-frame" />
          <div className="coord__preview-actions">
            <button type="button" className="btn btn--primary" disabled={sending} onClick={() => void send(preview.versao)}>
              {sending ? 'Enviando…' : 'Confirmar envio'}
            </button>
            <button type="button" disabled={sending} onClick={() => setPreview(null)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn--primary" disabled={blocked !== null || sending} onClick={() => void openPreview()}>
          {view.envio ? 'Enviar de novo' : 'Enviar ao financeiro'}
        </button>
      )}
      {result && (
        <p className={result.ok ? 'coord__ok' : 'coord__error'} role={result.ok ? 'status' : 'alert'}>
          {result.msg}
        </p>
      )}
    </Reveal>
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
        {!view && !failed && <PageSkeleton lines={7} />}
        {view && (
          <>
            <header className="top pagehead">
              <h1 className="display">Metas da coordenação · {monthName(view.month)}</h1>
              {other && (
                <button type="button" onClick={() => { setSaveFailed(false); setMonth(other); }}>
                  Ver {monthName(other)}
                </button>
              )}
            </header>
            <Reveal as="section" className="card">
              <ul className="coord__parts">
                <Part index={0} label="Total" worth={100} got={view.estimativa} />
                <Part
                  index={1}
                  label="Fatia da equipe"
                  worth={50}
                  got={view.estimativa === null ? null : round1(view.estimativa - delivered)}
                  note={view.equipe.media === null ? undefined : `média do time ${num(round1(view.equipe.media))}%`}
                />
                <Part index={2} label="Entregas" worth={50} got={delivered} note={`${done} de ${view.entregas.length} cumpridas`} />
              </ul>
              <ul className="coord__list">
                {/* key includes month and server state so the row inputs restart from what was saved */}
                {view.entregas.map((d) => (
                  <Delivery key={`${view.month}:${d.id}:${d.status}:${d.obs}`} d={d} view={view} onSave={save} />
                ))}
              </ul>
              {saveFailed && <p className="coord__error" role="alert">{SAVE_FAILED}</p>}
              <small className="perf__foot">Estimativa, não é o cálculo oficial. As entregas são conferidas pelos sócios.</small>
            </Reveal>
            {view.canSend && <Fechamento key={view.month} view={view} onSent={() => setRefresh((n) => n + 1)} />}
          </>
        )}
      </div>
    </>
  );
}
