import { useEffect, useState } from 'react';
import { BomControlePanel } from './components/BomControlePanel';
import { Login } from './components/Login';
import { SourceCard } from './components/SourceCard';
import { ThreeCxPanel } from './components/ThreeCxPanel';
import { WootdeskPanel } from './components/WootdeskPanel';
import { useAlerts } from './hooks/useAlerts';
import { useSnapshot } from './hooks/useSnapshot';

type Theme = 'dark' | 'light';

export default function App() {
  const { snapshot, stale, authRequired } = useSnapshot();
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('theme') === 'light' ? 'light' : 'dark'));
  const [muted, setMuted] = useState(false);

  useAlerts(snapshot?.wootdesk.data ?? null, muted);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
  }, [theme]);

  if (authRequired) return <Login onDone={() => location.reload()} />;

  return (
    <div className="shell">
      <header className="top">
        <span className="logo-tile logo-tile--mark"><img src="/logo-mark.svg" alt="MSTI do Brasil" /></span>
        <h1>Painel de operação</h1>
        {stale && <span className="badge">Dados desatualizados</span>}
        <button onClick={() => setMuted(!muted)}>{muted ? '🔕 Som desligado' : '🔔 Som'}</button>
        <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
        </button>
        <button onClick={() => void document.documentElement.requestFullscreen()}>Tela cheia</button>
      </header>
      {snapshot && (
        <main className="grid">
          <SourceCard title="Wootdesk" state={snapshot.wootdesk}>
            {(d) => <WootdeskPanel data={d} />}
          </SourceCard>
          <SourceCard title="Bom Controle" state={snapshot.bomcontrole}>
            {(d) => <BomControlePanel data={d} />}
          </SourceCard>
          <SourceCard title="3CX" state={snapshot.threecx}>
            {(d) => <ThreeCxPanel data={d} />}
          </SourceCard>
        </main>
      )}
    </div>
  );
}
