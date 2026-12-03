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

export function BomControlePanel({ data }: { data: BomControleData }) {
  const [periodId, setPeriodId] = useState<PeriodId>('today');
  const period = data.periods[periodId];
  const range = period.from === period.to ? shortDay(period.from) : `${shortDay(period.from)} a ${shortDay(period.to)}`;

  const present = new Set(data.agents.flatMap((a) => a.stages.map((s) => s.stage)));
  const columns = [...STAGE_ORDER, ...[...present].filter((s) => !STAGE_ORDER.includes(s)).sort()].filter((s) => present.has(s) || STAGE_ORDER.slice(0, 5).includes(s));
  const moved = new Map(period.byAgent.map((a) => [a.name, a]));
  const countIn = (stages: { stage: string; count: number }[], stage: string): number => stages.find((s) => s.stage === stage)?.count ?? 0;

  return (
    <>
      <div className="period" role="group" aria-label="Período">
        {PERIODS.map((p) => (
          <button key={p.id} type="button" aria-pressed={p.id === periodId} onClick={() => setPeriodId(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="stats">
        <Stat label="Em aberto agora" value={data.open} />
        <Stat label="Finalizados" value={data.finished.reduce((n, s) => n + s.count, 0)} />
        <Stat label={`Abertos (${range})`} value={period.opened} />
        <Stat label={`Concluídos (${range})`} value={period.closed} />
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
              <td>{moved.get(a.name)?.opened ?? 0}</td>
              <td>{moved.get(a.name)?.closed ?? 0}</td>
              {columns.map((s) => (
                <td key={s}>{countIn(a.stages, s) || '·'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
