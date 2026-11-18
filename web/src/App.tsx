import { useEffect, useState } from 'react';
import { Login } from './components/Login';
import { SourceCard } from './components/SourceCard';
import { useSnapshot } from './hooks/useSnapshot';

type Theme = 'dark' | 'light';

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <span className="stat__value">{value}</span>
      <span className="stat__label">{label}</span>
    </div>
  );
}

function List({ rows }: { rows: { key: string; value: number | string }[] }) {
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

const minutes = (s: number | null): string => (s === null ? '—' : `${Math.round(s / 60)} min`);

export default function App() {
  const { snapshot, stale, authRequired } = useSnapshot();
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') === 'light' ? 'light' : 'dark'));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);

  if (authRequired) return <Login onDone={() => location.reload()} />;

  return (
    <div className="shell">
      <header className="top">
        <img src="/logo.png" alt="MSTI do Brasil" height={44} />
        <h1>Painel de operação</h1>
        {stale && <span className="badge">Dados desatualizados</span>}
        <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
        </button>
        <button onClick={() => void document.documentElement.requestFullscreen()}>Tela cheia</button>
      </header>
      {snapshot && (
        <main className="grid">
          <SourceCard title="Wootdesk" state={snapshot.wootdesk}>
            {(d) => (
              <>
                <div className="stats">
                  <Stat label="Abertas" value={d.open} />
                  <Stat label="Sem atribuição" value={d.unassigned} />
                  <Stat label="1ª resposta" value={minutes(d.firstResponseAvgSec)} />
                </div>
                <List rows={d.byAgent.map((a) => ({ key: a.name, value: a.open }))} />
              </>
            )}
          </SourceCard>
          <SourceCard title="Bom Controle" state={snapshot.bomcontrole}>
            {(d) => (
              <>
                <div className="stats">
                  <Stat label="Chamados abertos" value={d.open} />
                </div>
                <List rows={d.byResponsible.map((r) => ({ key: r.name, value: r.count }))} />
                <List rows={d.byPriority.map((p) => ({ key: p.priority, value: p.count }))} />
              </>
            )}
          </SourceCard>
          <SourceCard title="3CX" state={snapshot.threecx}>
            {(d) => (
              <>
                <div className="stats">
                  <Stat label="Chamadas ativas" value={d.activeCalls} />
                  <Stat label="Perdidas hoje" value={d.missedToday ?? "—"} />
                  <Stat label="Na fila" value={d.queueWaiting} />
                </div>
                <List rows={d.agents.map((a) => ({ key: a.name, value: a.status }))} />
              </>
            )}
          </SourceCard>
        </main>
      )}
    </div>
  );
}
