import { ExternalLink, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { groupName, groupOrder, parseDt } from '../lib/dt';
import type { Novidade, NovidadesView } from '../types';
import { LOAD_FAILED, useDesempenhoApi, type Props } from './Desempenho';
import { TechBar } from './TechBar';
import { Reveal } from './ui/Reveal';
import { PageSkeleton } from './ui/Skeleton';

const day = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const at = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Case and accent insensitive. */
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function matches(item: Novidade, query: string): boolean {
  const q = fold(query.trim());
  return !q || fold([item.title, item.expedicao, ...item.topics.map((t) => t.title)].join(' ')).includes(q);
}

type Topic = Novidade['topics'][number];

/** DTs by kind, innovations first. */
function groups(topics: Topic[]): [string, Topic[]][] {
  const by = new Map<string, Topic[]>();
  for (const t of topics) by.set(t.kind, [...(by.get(t.kind) ?? []), t]);
  return [...by.entries()].sort(([a], [b]) => groupOrder(a) - groupOrder(b));
}

function Item({ item }: { item: Novidade }) {
  return (
    <li className="news__item">
      <div className="news__meta">
        <time dateTime={item.when}>{day(item.when)}</time>
        <span>{item.expedicao}</span>
        {item.nova && <span className="news__new">nova</span>}
      </div>
      <h2 className="news__title">
        <a href={item.url} target="_blank" rel="noopener noreferrer">
          {item.title}
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      </h2>
      {item.topics.length > 0 ? (
        groups(item.topics).map(([kind, list]) => (
          <section key={kind} className="news__group">
            <h3>
              {groupName(kind)} <span>{list.length}</span>
            </h3>
            <ul className="news__topics">
              {list.map((t) => {
                const dt = parseDt(t.title);
                return (
                  <li key={t.url} className="news__dt">
                    <span className="news__area">{dt.area ?? ''}</span>
                    <a href={t.url} target="_blank" rel="noopener noreferrer" title={t.title}>
                      {dt.text}
                    </a>
                    {dt.codes.length > 0 && <span className="news__codes">{dt.codes.join(' · ')}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      ) : (
        <p className="news__none">Os documentos desta versão ainda não foram publicados no TDN.</p>
      )}
    </li>
  );
}

/** "Novidades TOTVS": the Food PDV release pages TOTVS publishes on TDN, newest first, for everyone logged in. */
export function Novidades({ navigate = (url) => location.assign(url) }: Props) {
  const { data, failed } = useDesempenhoApi<NovidadesView>('/api/novidades', '/painel/novidades', navigate);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => data?.items.filter((i) => matches(i, query)) ?? [], [data, query]);

  return (
    <>
      <TechBar current="novidades" />
      <div className="shell perf news">
        {failed && <p className="banner banner--bad">{LOAD_FAILED}</p>}
        {!data && !failed && <PageSkeleton lines={6} />}
        {data && (
          <>
            <header className="top pagehead">
              <h1 className="display">Novidades TOTVS</h1>
              {data.updatedAt && <span className="perf__updated">TDN lido em {at(data.updatedAt)}</span>}
            </header>
            {data.error && (
              <p className="banner banner--bad">
                {data.error} <small>A lista mostra a última leitura que deu certo.</small>
              </p>
            )}
            <Reveal as="section" className="card">
              <label className="news__search">
                <Search size={16} aria-hidden="true" />
                <input type="search" placeholder="Buscar por versão ou assunto" aria-label="Buscar nas novidades" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              {data.items.length === 0 ? (
                <p className="news__empty">Nenhuma publicação lida do TDN ainda.</p>
              ) : shown.length === 0 ? (
                <p className="news__empty">Nada encontrado para “{query.trim()}”.</p>
              ) : (
                <ul className="news__list">
                  {shown.map((i) => (
                    <Item key={i.id} item={i} />
                  ))}
                </ul>
              )}
              <small className="perf__foot">Food PDV, lido do TDN da TOTVS algumas vezes por dia. Quando sai uma publicação nova, todos do cadastro recebem um e-mail.</small>
            </Reveal>
          </>
        )}
      </div>
    </>
  );
}
