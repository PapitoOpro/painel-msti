import { useEffect, useState } from 'react';

type Tool = 'painel' | 'ferramentas' | 'desempenho' | 'equipe';

const TOOLS: { id: Tool; label: string; href: string; only?: 'suporte' | 'gestor' }[] = [
  { id: 'painel', label: 'Painel', href: '/painel' },
  { id: 'ferramentas', label: 'Ferramentas', href: '/ferramentas/' },
  { id: 'desempenho', label: 'Meu desempenho', href: '/painel/desempenho', only: 'suporte' },
  { id: 'equipe', label: 'Desempenho da equipe', href: '/painel/equipe', only: 'gestor' },
];

interface Props {
  /** Ferramenta aberta; ausente na página inicial da área. */
  current?: Tool;
  navigate?: (url: string) => void;
}

/** Barra comum da área técnica; as Ferramentas (TOTVS) repetem a mesma marcação e classes. */
export function TechBar({ current, navigate = (url) => location.assign(url) }: Props) {
  const [me, setMe] = useState<{ email: string; suporte?: boolean; gestor?: boolean } | null>(null);
  const email = me?.email ?? null;

  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/auth/me', { signal: ctrl.signal, credentials: 'same-origin' })
      .then(async (res) => (res.ok ? ((await res.json()) as { email: string; suporte?: boolean; gestor?: boolean }) : null))
      .then(setMe)
      .catch(() => undefined);
    return () => ctrl.abort();
  }, []);

  const logout = async () => {
    try {
      await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      navigate('/');
    }
  };

  return (
    <nav className="techbar" aria-label="Área técnica">
      <a className="techbar__brand" href="/">
        <img src={`${import.meta.env.BASE_URL}logo-mark.svg`} alt="" />
        <span>Área técnica</span>
      </a>
      <div className="techbar__nav">
        {TOOLS.filter((t) => !t.only || me?.[t.only]).map((t) => (
          <a key={t.id} href={t.href} aria-current={t.id === current ? 'page' : undefined}>
            {t.label}
          </a>
        ))}
      </div>
      <div className="techbar__user">
        {email && <span>{email}</span>}
        <button type="button" onClick={() => void logout()}>
          Sair
        </button>
      </div>
    </nav>
  );
}
