import { Bell, BellOff, Maximize } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BomControlePanel } from './components/BomControlePanel';
import { SourceCard } from './components/SourceCard';
import { TechBar } from './components/TechBar';
import { ThreeCxPanel } from './components/ThreeCxPanel';
import { WootdeskPanel } from './components/WootdeskPanel';
import { Reveal } from './components/ui/Reveal';
import { Skeleton } from './components/ui/Skeleton';
import { useAlerts } from './hooks/useAlerts';
import { useSnapshot } from './hooks/useSnapshot';
import type { Snapshot } from './types';

const hhmm = (ms: number): string => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Newest reading among the sources, or null before the first one. */
export function lastUpdate(snapshot: Snapshot | null): number | null {
  if (!snapshot) return null;
  const times = [snapshot.wootdesk, snapshot.bomcontrole, snapshot.threecx].map((s) => (s.updatedAt ? Date.parse(s.updatedAt) : 0));
  const newest = Math.max(...times);
  return newest > 0 ? newest : null;
}

/** "ao vivo · atualizado às 16:38", or the warning when the data stopped coming. A still dot: nothing pulses. */
function LiveStatus({ snapshot, stale }: { snapshot: Snapshot | null; stale: boolean }) {
  const at = lastUpdate(snapshot);
  if (stale && snapshot) {
    return (
      <span className="live live--stale" role="status">
        <span className="live__dot" aria-hidden="true" />
        Dados desatualizados{at ? ` · última leitura às ${hhmm(at)}` : ''}
      </span>
    );
  }
  if (!at) return null;
  return (
    <span className="live" role="status">
      <span className="live__dot" aria-hidden="true" />
      ao vivo · atualizado às {hhmm(at)}
    </span>
  );
}

export default function App() {
  const { snapshot, stale, authRequired } = useSnapshot();
  const [muted, setMuted] = useState(false);

  useAlerts(snapshot?.wootdesk.data ?? null, muted);

  useEffect(() => {
    // Login único da área técnica: volta para cá depois de entrar.
    if (authRequired) location.assign('/?next=/painel');
  }, [authRequired]);

  if (authRequired) return null;

  const sound = muted ? 'Ligar som dos alertas' : 'Desligar som dos alertas';
  return (
    <>
      <TechBar current="painel" />
      <div className="shell">
        <header className="top pagehead">
          <h1 className="display">Painel de operação</h1>
          <LiveStatus snapshot={snapshot} stale={stale} />
          <div className="top__actions">
            <button type="button" className="icon-btn" aria-label={sound} title={sound} aria-pressed={!muted} onClick={() => setMuted(!muted)}>
              {muted ? <BellOff size={18} aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}
            </button>
            <button type="button" className="icon-btn" aria-label="Tela cheia" title="Tela cheia" onClick={() => void document.documentElement.requestFullscreen()}>
              <Maximize size={18} aria-hidden="true" />
            </button>
          </div>
        </header>
        <main className="grid">
          {snapshot ? (
            <>
              <Reveal index={0} className="grid__cell">
                <SourceCard title="Wootdesk" state={snapshot.wootdesk}>
                  {(d) => <WootdeskPanel data={d} />}
                </SourceCard>
              </Reveal>
              <Reveal index={1} className="grid__cell">
                <SourceCard title="Bom Controle" state={snapshot.bomcontrole}>
                  {(d) => <BomControlePanel data={d} />}
                </SourceCard>
              </Reveal>
              <Reveal index={2} className="grid__cell">
                <SourceCard title="3CX" state={snapshot.threecx}>
                  {(d) => <ThreeCxPanel data={d} />}
                </SourceCard>
              </Reveal>
            </>
          ) : (
            [0, 1, 2].map((i) => (
              <section key={i} className="card">
                <Skeleton lines={7} />
              </section>
            ))
          )}
        </main>
      </div>
    </>
  );
}
