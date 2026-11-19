import type { BomControleData } from '../types';
import { Stat } from './Stat';

const SP = { timeZone: 'America/Sao_Paulo' } as const;
const dayMonth = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { ...SP, day: '2-digit', month: '2-digit' });
const time = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { ...SP, hour: '2-digit', minute: '2-digit' });

function Rows({ rows }: { rows: { key: string; value: number }[] }) {
  return (
    <ul className="list">
      {rows.map((r) => (
        <li key={r.key}>
          <span>{r.key}</span>
          <b>{r.value}</b>
        </li>
      ))}
    </ul>
  );
}

export function BomControlePanel({ data }: { data: BomControleData }) {
  const [, month, day] = data.openedLastDay.date.split('-');
  return (
    <>
      <div className="stats">
        <Stat label="Abertos" value={data.open} />
        <Stat label={`Abertos em ${day}/${month}`} value={data.openedLastDay.count} />
      </div>
      <p className="muted">
        Relatório de {dayMonth(data.reportAt)} às {time(data.reportAt)}. Atualiza uma vez por dia.
      </p>

      <h3>Por responsável</h3>
      <Rows rows={data.byAgent.filter((a) => a.open > 0).map((a) => ({ key: a.name, value: a.open }))} />
      <h3>Por etapa</h3>
      <Rows rows={data.byStage.map((s) => ({ key: s.stage, value: s.count }))} />
      <h3>Por prioridade</h3>
      <Rows rows={data.byPriority.map((p) => ({ key: p.priority, value: p.count }))} />
    </>
  );
}
