import { useEffect, useRef, useState } from 'react';
import type { DesempenhoView, MetricId, MetricView, Situation, ToFinish } from '../types';
import { TechBar } from './TechBar';
import { Bar } from './ui/Bar';
import { Reveal } from './ui/Reveal';
import { PageSkeleton } from './ui/Skeleton';

export const LABEL: Record<MetricId, string> = {
  prazo: 'Chamados no prazo',
  reabertura: 'Reabertura',
  primeiraResposta: '1ª resposta em até 30 min',
  satisfacao: 'Satisfação (notas 4 e 5)',
  respondidas: 'Pesquisas respondidas',
};
export const SITUATION: Record<Situation, string> = { atingida: '✔', quase: 'quase lá', atencao: 'atenção', abaixo: 'abaixo' };
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const PRIORITY: Record<string, string> = { Critica: 'Crítica' };
const BUSINESS_DAY_MIN = 540;

export const monthName = (ym: string): string => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;
const TZ = 'America/Sao_Paulo';
const spDay = (d: Date): string => d.toLocaleDateString('pt-BR', { timeZone: TZ });
/** Time of day, with the date in front when it is not today (São Paulo). */
function when(iso: string): string {
  const d = new Date(iso);
  const t = d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  if (spDay(d) === spDay(new Date())) return t;
  return `${d.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' })} ${t}`;
}
const SOURCES: { label: string; ids: MetricId[] }[] = [
  { label: 'Chamados', ids: ['prazo', 'reabertura'] },
  { label: 'Wootdesk', ids: ['primeiraResposta', 'satisfacao', 'respondidas'] },
];

function late(min: number): string {
  if (min >= BUSINESS_DAY_MIN) {
    const days = Math.floor(min / BUSINESS_DAY_MIN);
    return `${days} ${days === 1 ? 'dia útil' : 'dias úteis'} atrasado`;
  }
  return `${Math.max(1, Math.round(min / 60))} h úteis atrasado`;
}

const finishText = (t: ToFinish): string => `#${t.id} ${PRIORITY[t.priority] ?? t.priority}, ${t.dueToday ? 'vence hoje' : late(t.overdueMin)}`;

function Metric({ m, lock, index }: { m: MetricView; lock: boolean; index: number }) {
  const target = `${m.kind === 'min' ? 'meta' : 'máx'} ${m.target}%`;
  let body;
  if (!m.available) body = <span className="perf__note">sem dados agora</span>;
  else if (m.fewCases || m.value === null) body = <span className="perf__note">poucos casos ainda</span>;
  else
    body = (
      <>
        <Bar percent={m.value} fillClass={`perf__fill--${m.situation ?? 'none'}`} delay={0.15 + index * 0.06} />
        <strong className="perf__value">{Math.round(m.value)}%</strong>
        <span className="perf__target">{target}</span>
        {m.situation && <span className={`perf__sit perf__sit--${m.situation}`}>{SITUATION[m.situation]}</span>}
      </>
    );
  return (
    <li className="perf__row">
      <span className="perf__label">{LABEL[m.id]}</span>
      <span className="perf__data">{body}</span>
      {lock && <small className="perf__lock">Com satisfação abaixo de 4,0, esta meta não conta.</small>}
    </li>
  );
}

/** Goals of one person: rows, where to focus and what to finish. Shared by "Meu desempenho" and the team view. */
export function PerfCard({ view }: { view: DesempenhoView }) {
  const allMet = view.metrics.length > 0 && view.metrics.every((m) => m.situation === 'atingida');
  return (
    <section className="card">
      <ul className="perf__list">
        {view.metrics.map((m, i) => (
          <Metric key={m.id} m={m} index={i} lock={m.id === 'primeiraResposta' && view.lockWarning} />
        ))}
        <li className="perf__row perf__row--manual">
          <span className="perf__label">Qualidade e rotina — avaliada pelo gestor</span>
        </li>
      </ul>
      <div className="perf__next">
        {view.focus.length > 0 && (
          <p>
            <b>Onde focar:</b> {view.focus.map((id) => LABEL[id]).join(', ')}
          </p>
        )}
        {allMet && <p>Todas as metas atingidas. Continue assim.</p>}
        {view.toFinish.length > 0 && (
          <p>
            <b>Para terminar:</b> {view.toFinish.map(finishText).join(' · ')}
          </p>
        )}
      </div>
      <small className="perf__foot">Prazo medido até a última interação registrada no chamado.</small>
    </section>
  );
}

export interface Props {
  navigate?: (url: string) => void;
}

/** Loads a desempenho endpoint once; 401 goes to login (back to `here`), 403 to the painel. */
export function useDesempenhoApi<T>(url: string, here: string, navigate: (url: string) => void, refresh = 0): { data: T | null; failed: boolean } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  // Loaded once: a new navigate function on each render must not refetch.
  const go = useRef(navigate);
  go.current = navigate;

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal, credentials: 'same-origin' })
      .then(async (res) => {
        if (res.status === 401) return go.current(`/?next=${here}`);
        if (res.status === 403) return go.current('/painel');
        if (!res.ok) throw new Error(`http ${res.status}`);
        setData((await res.json()) as T);
        setFailed(false);
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setFailed(Boolean(err));
      });
    return () => ctrl.abort();
  }, [url, here, refresh]);

  return { data, failed };
}

/** "Chamados: 10:05 · Wootdesk: 10:12" — last update of each source, from the first metric that has one. */
export function updatedText(view: DesempenhoView | null): string {
  return SOURCES.flatMap(({ label, ids }) => {
    const at = view?.metrics.find((m) => ids.includes(m.id) && m.updatedAt)?.updatedAt;
    return at ? [`${label}: ${when(at)}`] : [];
  }).join(' · ');
}

export const LOAD_FAILED = 'Não foi possível carregar agora. Tente de novo em instantes.';

/** "Meu desempenho": the logged-in support member's own numbers against the support goals. */
export function Desempenho({ navigate = (url) => location.assign(url) }: Props) {
  const { data: view, failed } = useDesempenhoApi<DesempenhoView>('/api/desempenho', '/painel/desempenho', navigate);
  const updated = updatedText(view);

  return (
    <>
      <TechBar current="desempenho" />
      <div className="shell perf">
        {failed && <p className="banner banner--bad">{LOAD_FAILED}</p>}
        {!view && !failed && <PageSkeleton />}
        {view && (
          <>
            <header className="top pagehead">
              <h1 className="display">Meu desempenho · {monthName(view.month)}</h1>
              {updated && <span className="perf__updated" title="Última atualização de cada fonte">{updated}</span>}
            </header>
            <Reveal>
              <PerfCard view={view} />
            </Reveal>
          </>
        )}
      </div>
    </>
  );
}
