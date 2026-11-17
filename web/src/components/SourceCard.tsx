import type { ReactNode } from 'react';
import type { SourceState } from '../types';

interface Props<T> {
  title: string;
  state: SourceState<T>;
  children: (data: T) => ReactNode;
}

const fmt = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '--:--';

export function SourceCard<T>({ title, state, children }: Props<T>) {
  const down = state.status === 'down';
  if (state.status === 'disabled') {
    return (
      <section className="card card--soon">
        <header className="card__head">
          <h2>{title}</h2>
        </header>
        <div className="card__down">
          <strong>Em breve</strong>
        </div>
      </section>
    );
  }
  return (
    <section className={`card${down ? ' card--down' : ''}`}>
      <header className="card__head">
        <h2>{title}</h2>
        <span className="card__time">{fmt(state.updatedAt)}</span>
      </header>
      {down ? (
        <div className="card__down">
          <strong>Indisponível</strong>
          <span>Última atualização {fmt(state.updatedAt)}</span>
        </div>
      ) : (
        state.data && children(state.data)
      )}
    </section>
  );
}
