import { Pencil, Trash2, UserPlus } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import type { PessoaInput, PessoaView } from '../types';
import { LOAD_FAILED, useDesempenhoApi, type Props } from './Desempenho';
import { TechBar } from './TechBar';
import { Confirm, Drawer } from './ui/Overlay';
import { Reveal } from './ui/Reveal';
import { Skeleton } from './ui/Skeleton';

type Flag = 'suporte' | 'gestor' | 'coordenador' | 'socio';

const FLAGS: { id: Flag; label: string; help: string }[] = [
  { id: 'suporte', label: 'Suporte', help: 'vê Meu desempenho' },
  { id: 'gestor', label: 'Gestor', help: 'vê Desempenho da equipe' },
  { id: 'coordenador', label: 'Coordenador', help: 'vê Minhas metas' },
  { id: 'socio', label: 'Sócio', help: 'vê Coordenação e marca as entregas' },
];
const ROLE: Record<PessoaView['role'], string> = { tecnico: 'Técnico', apoio: 'Apoio' };

const ERRORS: Record<string, string> = {
  exists: 'Esse e-mail já está cadastrado.',
  admin_reserved: 'Esse e-mail é o administrador do painel.',
  invalid_body: 'Confira os campos: e-mail @mstiautomacao.com.br e nome preenchido.',
  not_found: 'Essa pessoa não está mais no cadastro. Recarregue a página.',
};
const SAVE_FAILED = 'Não foi possível salvar. Tente de novo.';
const HERE = '/painel/cadastro';

interface Draft extends PessoaInput {
  email: string;
  pass: string;
  wootdeskName: string;
  limparSenha: boolean;
}

// Apoio by default: every técnico gets a row on the support board, so that is a deliberate choice.
const empty = (): Draft => ({
  email: '',
  name: '',
  role: 'apoio',
  suporte: false,
  gestor: false,
  coordenador: false,
  socio: false,
  wootdeskName: '',
  pass: '',
  limparSenha: false,
});

const fromView = (p: PessoaView): Draft => ({ ...empty(), ...p, wootdeskName: p.wootdeskName ?? '' });

const personUrl = (email: string): string => `/api/cadastro/${encodeURIComponent(email)}`;

/** The body the server expects: blank password is left out (keeps the current one). */
function bodyOf(d: Draft, isNew: boolean): Record<string, unknown> {
  const { email, pass, limparSenha, ...rest } = d;
  return {
    ...(isNew ? { email: email.trim() } : {}),
    ...rest,
    ...(pass ? { pass } : {}),
    ...(limparSenha ? { limparSenha: true } : {}),
  };
}

/** Team registry, for the fixed administrator only: who logs in and what each person sees. */
export function Cadastro({ navigate = (url) => location.assign(url) }: Props) {
  const [refresh, setRefresh] = useState(0);
  const { data: people, failed } = useDesempenhoApi<PessoaView[]>('/api/cadastro', HERE, navigate, refresh);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<PessoaView | null>(null);
  // Keeps the form on screen while the panel slides out.
  const lastDraft = useRef<Draft | null>(null);
  if (draft) lastDraft.current = draft;
  const shown = draft ?? lastDraft.current;

  /** Sends one change; true when it went through. 401 goes to the login. */
  const send = async (url: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (res.status === 401) {
        navigate(`/?next=${HERE}`);
        return false;
      }
      if (!res.ok) {
        const code = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? '';
        setError(ERRORS[code] ?? SAVE_FAILED);
        return false;
      }
      setError(null);
      setRefresh((n) => n + 1);
      return true;
    } catch {
      setError(SAVE_FAILED);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const open = (d: Draft, creating: boolean) => {
    setError(null);
    setIsNew(creating);
    setDraft(d);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const ok = isNew
      ? await send('/api/cadastro', 'POST', bodyOf(draft, true))
      : await send(personUrl(draft.email), 'PUT', bodyOf(draft, false));
    if (ok) setDraft(null);
  };

  const remove = async (p: PessoaView) => {
    const ok = await send(personUrl(p.email), 'DELETE');
    setRemoving(null);
    if (ok && draft?.email === p.email) setDraft(null);
  };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  return (
    <>
      <TechBar current="cadastro" />
      <div className="shell perf cad">
        {failed && <p className="banner banner--bad">{LOAD_FAILED}</p>}
        <header className="top pagehead">
          <h1 className="display">Cadastro da equipe</h1>
          <button type="button" className="btn btn--primary" onClick={() => open(empty(), true)}>
            <UserPlus size={16} aria-hidden="true" />
            Incluir pessoa
          </button>
        </header>
        <p className="cad__intro">Quem está nesta lista pode entrar no painel e nas ferramentas. Quem for removido perde o acesso na hora.</p>
        {error && !draft && (
          <p className="coord__error" role="alert">
            {error}
          </p>
        )}

        <Drawer open={Boolean(draft)} title={isNew ? 'Incluir pessoa' : `Editar ${shown?.name ?? ''}`} onClose={() => setDraft(null)}>
          {shown && (
            <form className="cad__form" onSubmit={(e) => void save(e)}>
              <div className="cad__field">
                <label htmlFor="cad-email">E-mail</label>
                <input id="cad-email" type="email" required data-autofocus={isNew || undefined} readOnly={!isNew} value={shown.email} onChange={(e) => set('email', e.target.value)} />
              </div>
              <div className="cad__field">
                <label htmlFor="cad-name">Nome</label>
                <input id="cad-name" type="text" required data-autofocus={!isNew || undefined} maxLength={80} aria-describedby="cad-name-help" value={shown.name} onChange={(e) => set('name', e.target.value)} />
                <small id="cad-name-help">Exatamente como aparece no Bom Controle. Mudar o nome pode separar o histórico de desempenho.</small>
              </div>
              <div className="cad__field">
                <label htmlFor="cad-role">Tipo</label>
                <select id="cad-role" value={shown.role} onChange={(e) => set('role', e.target.value as Draft['role'])}>
                  <option value="tecnico">Técnico — atende chamados</option>
                  <option value="apoio">Apoio — só acompanha, não entra na fila</option>
                </select>
              </div>
              <fieldset className="cad__flags">
                <legend>Funções</legend>
                {FLAGS.map((fl) => (
                  <label key={fl.id}>
                    <input type="checkbox" checked={shown[fl.id]} onChange={(e) => set(fl.id, e.target.checked)} />
                    {fl.label} <span className="coord__meta">— {fl.help}</span>
                  </label>
                ))}
              </fieldset>
              <div className="cad__field">
                <label htmlFor="cad-wootdesk">Nome no Wootdesk</label>
                <input id="cad-wootdesk" type="text" maxLength={80} aria-describedby="cad-wootdesk-help" value={shown.wootdeskName} onChange={(e) => set('wootdeskName', e.target.value)} />
                <small id="cad-wootdesk-help">Só se for diferente do nome no Bom Controle.</small>
              </div>
              <div className="cad__field">
                <label htmlFor="cad-pass">Senha da caixa</label>
                <input
                  id="cad-pass"
                  type="password"
                  autoComplete="new-password"
                  maxLength={200}
                  aria-describedby="cad-pass-help"
                  value={shown.pass}
                  disabled={shown.limparSenha}
                  onChange={(e) => set('pass', e.target.value)}
                />
                <small id="cad-pass-help">Senha do e-mail da pessoa, para ler os avisos do Bom Controle. Deixe em branco para manter a atual.</small>
                {!isNew && (
                  <label className="cad__check">
                    <input type="checkbox" checked={shown.limparSenha} onChange={(e) => set('limparSenha', e.target.checked)} />
                    Apagar senha cadastrada
                  </label>
                )}
              </div>
              {error && (
                <p className="coord__error" role="alert">
                  {error}
                </p>
              )}
              <div className="cad__actions">
                <button type="submit" className="btn btn--primary" disabled={busy}>
                  Salvar
                </button>
                <button type="button" onClick={() => setDraft(null)}>
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </Drawer>

        {!people && !failed && (
          <section className="card">
            <Skeleton lines={6} />
          </section>
        )}
        {people && (
          <Reveal as="section" className="card">
            <table className="cad__table">
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>E-mail</th>
                  <th>Tipo</th>
                  <th>Funções</th>
                  <th>Senha da caixa</th>
                  <th>
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.email}>
                    <td>{p.name}</td>
                    <td>{p.email}</td>
                    <td>{ROLE[p.role]}</td>
                    <td>
                      {FLAGS.filter((fl) => p[fl.id]).map((fl) => (
                        <span key={fl.id} className="cad__tag">
                          {fl.label}
                        </span>
                      ))}
                    </td>
                    <td className={p.temSenha ? undefined : 'coord__meta'}>{p.temSenha ? 'cadastrada' : 'sem senha'}</td>
                    <td className="cad__row-actions">
                      <button type="button" onClick={() => open(fromView(p), false)}>
                        <Pencil size={14} aria-hidden="true" />
                        Editar
                      </button>
                      <button type="button" className="btn--quiet-danger" disabled={busy} onClick={() => setRemoving(p)}>
                        <Trash2 size={14} aria-hidden="true" />
                        Remover
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {people.length === 0 && <p className="coord__meta">Ninguém cadastrado ainda.</p>}
          </Reveal>
        )}
        <Confirm
          open={Boolean(removing)}
          title={`Remover ${removing?.name ?? ''}?`}
          message="A pessoa perde o acesso ao painel e às ferramentas na hora."
          confirmLabel="Sim, remover"
          busy={busy}
          onConfirm={() => removing && void remove(removing)}
          onCancel={() => setRemoving(null)}
        />
      </div>
    </>
  );
}
