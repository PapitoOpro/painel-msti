import { useEffect, useState } from 'react';
import { safeNext } from '../route';
import { Login } from './Login';
import { TechBar } from './TechBar';

type Session = { state: 'loading' } | { state: 'out' } | { state: 'in'; email: string };

const TOOLS = [
  {
    href: '/painel',
    title: 'Painel de operação',
    text: 'Atendimentos, chamados e telefonia em tempo real, com alertas de prazo.',
  },
  {
    href: '/ferramentas/',
    title: 'Ferramentas',
    text: 'Importação de planilhas, consulta NCM/CEST e CNPJ, e a base de conhecimento.',
  },
];

/** Página inicial da área técnica: login único e, depois dele, acesso livre às duas ferramentas. */
export function Portal() {
  const [session, setSession] = useState<Session>({ state: 'loading' });

  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/auth/me', { signal: ctrl.signal, credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) return setSession({ state: 'out' });
        const { email } = (await res.json()) as { email: string };
        setSession({ state: 'in', email });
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

  return (
    <>
      <TechBar />
      <main className="portal">
        <p className="portal__kicker">Área técnica MSTI</p>
        <h1>O que você precisa agora?</h1>
        <div className="portal__grid">
          {TOOLS.map((t) => (
            <a key={t.href} className="portal__card" href={t.href}>
              <h2>{t.title}</h2>
              <p>{t.text}</p>
              <span aria-hidden="true">Abrir →</span>
            </a>
          ))}
        </div>
      </main>
    </>
  );
}
