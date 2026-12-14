import { LogOut, Moon, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../hooks/useTheme';
import { toolsFor, type Me, type Tool } from '../tools';

interface Props {
  /** Ferramenta aberta; ausente na página inicial da área. */
  current?: Tool;
  navigate?: (url: string) => void;
  /** Called once with the signed-in person (or null), so the page can reuse it instead of asking again. */
  onMe?: (me: Me | null) => void;
}

/** Barra comum da área técnica; as Ferramentas (TOTVS) repetem a mesma marcação e classes. */
export function TechBar({ current, navigate = (url) => location.assign(url), onMe }: Props) {
  const [me, setMe] = useState<Me | null>(null);
  const { theme, toggle } = useTheme();
  const email = me?.email ?? null;
  // A notification: a new function on each render must not refetch.
  const notify = useRef(onMe);
  notify.current = onMe;

  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/auth/me', { signal: ctrl.signal, credentials: 'same-origin' })
      .then(async (res) => (res.ok ? ((await res.json()) as Me) : null))
      .then((m) => {
        setMe(m);
        notify.current?.(m);
      })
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

  const nextTheme = theme === 'dark' ? 'Tema claro' : 'Tema escuro';

  return (
    <nav className="techbar" aria-label="Área técnica">
      <a className="techbar__brand" href="/">
        <img src={`${import.meta.env.BASE_URL}logo-mark.svg`} alt="" />
        <span>Área técnica</span>
      </a>
      <div className="techbar__nav">
        {toolsFor(me).map((t) => (
          <a key={t.id} href={t.href} aria-current={t.id === current ? 'page' : undefined}>
            {t.label}
          </a>
        ))}
      </div>
      <div className="techbar__user">
        {email && <span>{email}</span>}
        <button type="button" className="techbar__icon" aria-label={nextTheme} title={nextTheme} onClick={toggle}>
          {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
        </button>
        <button type="button" className="techbar__logout" onClick={() => void logout()}>
          <LogOut size={15} aria-hidden="true" />
          Sair
        </button>
      </div>
    </nav>
  );
}
