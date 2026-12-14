import { X } from 'lucide-react';
import { useState } from 'react';
import type { BomControleData, PeriodId } from '../types';
import { Stat } from './Stat';

const SP = { timeZone: 'America/Sao_Paulo' } as const;
const dayMonth = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { ...SP, day: '2-digit', month: '2-digit' });
const time = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { ...SP, hour: '2-digit', minute: '2-digit' });
const shortDay = (ymd: string): string => ymd.split('-').reverse().slice(0, 2).join('/');

const PERIODS: { id: PeriodId; label: string }[] = [
  { id: 'today', label: 'Hoje' },
  { id: 'yesterday', label: 'Ontem' },
  { id: 'week', label: '7 dias' },
  { id: 'month', label: '30 dias' },
];

// Board order of Bom Controle; stages not listed here are appended after these.
const STAGE_ORDER = ['Fazer', 'Fazendo', 'Aguardando Resp Cliente', 'Parado', 'Feito', 'Pago'];
const STAGE_SHORT: Record<string, string> = { 'Aguardando Resp Cliente': 'Aguard.' };

export const ticketUrl = (n: number): string => `https://new.bomcontrole.com.br/service-desk/tickets/${n}`;

/** Which number was clicked; resolved against the current data, so it follows refreshes and period changes. */
type Pick = { kind: 'open' } | { kind: 'finished' } | { kind: 'opened' | 'closed'; agent?: string } | { kind: 'stage'; agent: string; stage: string };

interface Selection {
  title: string;
  count: number;
  ids: number[];
}

export function BomControlePanel({ data }: { data: BomControleData }) {
  const [periodId, setPeriodId] = useState<PeriodId>('today');
  const [pick, setPick] = useState<Pick | null>(null);
  const period = data.periods[periodId];
  const range = period.from === period.to ? shortDay(period.from) : `${shortDay(period.from)} a ${shortDay(period.to)}`;

  const present = new Set(data.agents.flatMap((a) => a.stages.map((s) => s.stage)));
  const columns = [...STAGE_ORDER, ...[...present].filter((s) => !STAGE_ORDER.includes(s)).sort()].filter((s) => present.has(s) || STAGE_ORDER.slice(0, 5).includes(s));
  const moved = new Map(period.byAgent.map((a) => [a.name, a]));
  const countIn = (stages: { stage: string; count: number }[], stage: string): number => stages.find((s) => s.stage === stage)?.count ?? 0;
  const finishedCount = data.finished.reduce((n, s) => n + s.count, 0);

  const ids = data.ticketIds;
  const periodIds = ids?.periods[periodId];
  const resolve = (p: Pick): Selection => {
    switch (p.kind) {
      case 'open':
        return { title: 'Em aberto agora', count: data.open, ids: ids?.open ?? [] };
      case 'finished':
        return { title: 'Finalizados', count: finishedCount, ids: ids?.finished ?? [] };
      case 'opened':
      case 'closed': {
        const word = p.kind === 'opened' ? (p.agent ? 'Abriu' : 'Abertos') : p.agent ? 'Fechou' : 'Concluídos';
        if (!p.agent) return { title: `${word} (${range})`, count: period[p.kind], ids: periodIds?.[p.kind] ?? [] };
        return { title: `${p.agent} · ${word} (${range})`, count: moved.get(p.agent)?.[p.kind] ?? 0, ids: periodIds?.byAgent[p.agent]?.[p.kind] ?? [] };
      }
      case 'stage': {
        const stages = data.agents.find((a) => a.name === p.agent)?.stages ?? [];
        return { title: `${p.agent} · ${p.stage}`, count: countIn(stages, p.stage), ids: ids?.byAgentStage[p.agent]?.[p.stage] ?? [] };
      }
    }
  };
  const key = (p: Pick | null): string => JSON.stringify(p);
  const isPicked = (p: Pick): boolean => key(p) === key(pick);
  const toggle = (p: Pick): void => setPick(isPicked(p) ? null : p);
  const selection = pick ? resolve(pick) : null;
  const missing = selection ? selection.count - selection.ids.length : 0;

  /** A table number: a button that lists its tickets, or a dot when there are none. */
  const cell = (n: number, p: Pick, label: string, empty: string) =>
    n > 0 ? (
      <button type="button" className="matrix__pick" aria-pressed={isPicked(p)} aria-label={`${label}: ${n}`} onClick={() => toggle(p)}>
        {n}
      </button>
    ) : (
      empty
    );

  return (
    <>
      <div className="period" role="group" aria-label="Período">
        {PERIODS.map((p) => (
          <button key={p.id} type="button" aria-pressed={p.id === periodId} onClick={() => setPeriodId(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="stats stats--4">
        <Stat label="Em aberto agora" value={data.open} onClick={() => toggle({ kind: 'open' })} pressed={isPicked({ kind: 'open' })} />
        <Stat label="Finalizados" value={finishedCount} onClick={() => toggle({ kind: 'finished' })} pressed={isPicked({ kind: 'finished' })} />
        <Stat label={`Abertos (${range})`} value={period.opened} onClick={() => toggle({ kind: 'opened' })} pressed={isPicked({ kind: 'opened' })} />
        <Stat label={`Concluídos (${range})`} value={period.closed} onClick={() => toggle({ kind: 'closed' })} pressed={isPicked({ kind: 'closed' })} />
      </div>
      <p className="muted">
        {data.liveAt
          ? `Lido do Bom Controle às ${time(data.liveAt)}.`
          : data.reportAt
            ? `Leitura direta indisponível. Base: relatório de ${dayMonth(data.reportAt)} às ${time(data.reportAt)}.`
            : 'Relatório diário ainda não encontrado: só tickets com atividade por e-mail.'}
        {!data.liveAt && data.lastEventAt && ` Último aviso ${dayMonth(data.lastEventAt)} às ${time(data.lastEventAt)}.`}
      </p>

      <h3>Por atendente</h3>
      <table className="matrix">
        <thead>
          <tr>
            <th scope="col">Atendente</th>
            <th scope="col" title={`Abertos no período (${range})`}>
              Abriu
            </th>
            <th scope="col" title={`Concluídos no período (${range})`}>
              Fechou
            </th>
            {columns.map((s) => (
              <th key={s} scope="col" title={s}>
                {STAGE_SHORT[s] ?? s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.agents.map((a) => (
            <tr key={a.name}>
              <th scope="row">{a.name}</th>
              <td>{cell(moved.get(a.name)?.opened ?? 0, { kind: 'opened', agent: a.name }, `${a.name}, abriu`, '0')}</td>
              <td>{cell(moved.get(a.name)?.closed ?? 0, { kind: 'closed', agent: a.name }, `${a.name}, fechou`, '0')}</td>
              {columns.map((s) => (
                <td key={s}>{cell(countIn(a.stages, s), { kind: 'stage', agent: a.name, stage: s }, `${a.name}, ${s}`, '·')}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {selection && (
        <section className="tickets" aria-label="Chamados">
          <div className="tickets__head">
            <h3>
              {selection.title} ({selection.count})
            </h3>
            <button type="button" className="icon-btn icon-btn--sm" aria-label="Fechar lista" onClick={() => setPick(null)}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {selection.ids.length > 0 && (
            <ul className="tickets__list">
              {selection.ids.map((n) => (
                <li key={n}>
                  <a href={ticketUrl(n)} target="_blank" rel="noopener noreferrer">
                    #{n}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {selection.count === 0 && <p className="muted">Nenhum chamado.</p>}
          {missing > 0 && (
            <p className="muted">
              {missing === selection.count ? 'Números indisponíveis: o Bom Controle não foi lido diretamente desta vez.' : `${missing} sem número (vindos do relatório diário).`}
            </p>
          )}
        </section>
      )}
    </>
  );
}
