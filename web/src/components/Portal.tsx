import { ArrowRight, BarChart3, ClipboardCheck, Gauge, LayoutDashboard, Newspaper, Users, Wrench, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { safeNext } from '../route';
import { toolsFor, type Me, type Tool } from '../tools';
import { Login } from './Login';
import { TechBar } from './TechBar';
import { AnimatedWords } from './ui/AnimatedWords';
import { Reveal } from './ui/Reveal';

type Session = { state: 'loading' } | { state: 'out' } | { state: 'in'; me: Me };

const ICON: Record<Tool, LucideIcon> = {
  painel: LayoutDashboard,
  ferramentas: Wrench,
  desempenho: Gauge,
  equipe: BarChart3,
  coordenacao: ClipboardCheck,
  cadastro: Users,
  novidades: Newspaper,
};
/** The two tools everyone uses get the big cards; the rest follow, smaller. */
const FEATURED: Tool[] = ['painel', 'ferramentas'];
const TITLE: Partial<Record<Tool, string>> = { painel: 'Painel de operação' };

/** Página inicial da área técnica: login único e, depois dele, acesso às telas que a pessoa pode abrir. */
export function Portal() {
  const [session, setSession] = useState<Session>({ state: 'loading' });

  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/auth/me', { signal: ctrl.signal, credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) return setSession({ state: 'out' });
        setSession({ state: 'in', me: (await res.json()) as Me });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setSession({ state: 'out' });
      });
    return () => ctrl.abort();
  }, []);

  if (session.state === 'loading') return null;

  if (session.state === 'out') {
    return (
      <Login
        onDone={() => {
          const next = safeNext(location.search);
          if (next) location.assign(next);
          else location.reload();
        }}
      />
    );
  }

  const tools = toolsFor(session.me);
  return (
    <>
      <TechBar />
      <main className="portal">
        <section className="portal__hero night" data-pointer>
          <div className="tech-grid" aria-hidden="true" />
          <div className="tech-grid tech-grid--glow" aria-hidden="true" />
          <div className="portal__hero-inner">
            <p className="kicker">Área técnica MSTI</p>
            <h1 className="display">
              <AnimatedWords text="O que você precisa agora?" />
            </h1>
          </div>
        </section>
        <div className="portal__grid">
          {tools.map((t, i) => {
            const Icon = ICON[t.id];
            const featured = FEATURED.includes(t.id);
            return (
              <Reveal key={t.id} index={i} className={featured ? 'portal__cell portal__cell--featured' : 'portal__cell'}>
                <a className="portal__card spotlight" href={t.href} data-pointer>
                  <span className="portal__icon" aria-hidden="true">
                    <Icon size={featured ? 22 : 18} />
                  </span>
                  <h2>{TITLE[t.id] ?? t.label}</h2>
                  <p>{t.text}</p>
                  <span className="portal__go" aria-hidden="true">
                    Abrir <ArrowRight size={16} />
                  </span>
                </a>
              </Reveal>
            );
          })}
        </div>
      </main>
    </>
  );
}
