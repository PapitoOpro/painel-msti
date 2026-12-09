import { useState } from 'react';
import type { DesempenhoView, MetricView, PillarId, PillarView, TeamView } from '../types';
import { LABEL, LOAD_FAILED, PerfCard, SITUATION, monthName, updatedText, useDesempenhoApi, type Props } from './Desempenho';
import { TechBar } from './TechBar';

const PILLAR: Record<PillarId, string> = { chamados: 'Chamados', satisfacao: 'Satisfação', atendimento: 'Atendimento', qualidade: 'Qualidade e rotina' };

function pillarText(p: PillarView): string {
  const note = p.locked ? 'trava de qualidade' : p.pending ? 'aguardando avaliação do gestor' : p.fewCases ? 'poucos casos' : '';
  return `${PILLAR[p.id]} (${p.weight}%) paga ${p.paid}%${note ? ` · ${note}` : ''}`;
}

function Cell({ m }: { m: MetricView }) {
  if (!m.available) return <td className="team__na" title="sem dados agora">—</td>;
  if (m.fewCases || m.value === null) return <td className="team__few">poucos casos</td>;
  return (
    <td>
      <strong>{Math.round(m.value)}%</strong>
      {m.situation && <span className={`perf__sit perf__sit--${m.situation}`}>{SITUATION[m.situation]}</span>}
    </td>
  );
}

/** "Desempenho da equipe": every support member plus the team total, for managers. */
export function Equipe({ navigate = (url) => location.assign(url) }: Props) {
  const { data: team, failed } = useDesempenhoApi<TeamView>('/api/desempenho/equipe', '/painel/equipe', navigate);
  const [open, setOpen] = useState<string | null>(null);
  const selected: DesempenhoView | undefined = team?.people.find((p) => p.person === open);
  const ids = team?.equipe.metrics.map((m) => m.id) ?? [];
  const updated = updatedText(team?.equipe ?? null);

  const pct = (n: number | null | undefined) =>
    n === null || n === undefined ? <td className="team__na" title="sem dados agora">—</td> : <td><strong>{Math.round(n)}%</strong></td>;
  const selectedVar = selected ? team?.variavel[selected.person] : null;

  const row = (v: DesempenhoView, total: boolean) => (
    <tr key={v.person} className={total ? 'team__total' : v.person === open ? 'team__open' : undefined}>
      <th scope="row">
        {total ? (
          v.person
        ) : (
          <button type="button" className="team__name" aria-expanded={v.person === open} onClick={() => setOpen(v.person === open ? null : v.person)}>
            {v.person}
          </button>
        )}
      </th>
      {ids.map((id) => {
        const m = v.metrics.find((x) => x.id === id);
        return m ? <Cell key={id} m={m} /> : <td key={id}>—</td>;
      })}
      {pct(total ? team?.mediaVariavel : team?.variavel[v.person]?.percent)}
    </tr>
  );

  return (
    <>
      <TechBar current="equipe" />
      <div className="shell perf">
        {failed && <p className="banner banner--bad">{LOAD_FAILED}</p>}
        {team && (
          <>
            <header className="top">
              <h1>Desempenho da equipe · {monthName(team.month)}</h1>
              {updated && <span className="perf__updated" title="Última atualização de cada fonte">{updated}</span>}
            </header>
            <section className="card team">
              <table className="team__table">
                <thead>
                  <tr>
                    <th scope="col">Pessoa</th>
                    {ids.map((id) => (
                      <th key={id} scope="col">
                        {LABEL[id]}
                      </th>
                    ))}
                    <th scope="col">Variável (estim.)</th>
                  </tr>
                </thead>
                <tbody>
                  {team.people.map((p) => row(p, false))}
                  {row(team.equipe, true)}
                </tbody>
              </table>
              <small className="perf__foot">Clique no nome para ver o detalhe. Equipe: soma dos casos de todos.</small>
            </section>
            {selected && (
              <>
                <h2 className="team__who">{selected.person}</h2>
                <PerfCard view={selected} />
                {selectedVar && (
                  <ul className="team__pillars">
                    {selectedVar.pillars.map((p) => (
                      <li key={p.id}>{pillarText(p)}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
