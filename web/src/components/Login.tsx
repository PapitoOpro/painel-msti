import { useState, type FormEvent } from 'react';

const TOO_MANY = 'Muitas tentativas. Aguarde alguns minutos.';

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const post = (url: string, body: unknown) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    if (!sent) {
      const res = await post('/auth/request', { email });
      if (res.status === 429) return setError(TOO_MANY);
      setSent(true);
      return;
    }
    const res = await post('/auth/verify', { email, code });
    if (res.status === 204) return onDone();
    setError(res.status === 429 ? TOO_MANY : 'Código inválido ou expirado.');
  }

  return (
    <main className="login">
      <img src="/logo.png" alt="MSTI do Brasil" width={120} />
      <form onSubmit={(e) => void submit(e)}>
        <label>
          E-mail corporativo
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent} />
        </label>
        {sent && (
          <label>
            Código recebido por e-mail
            <input inputMode="numeric" pattern="[0-9]{6}" required value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="submit">{sent ? 'Entrar' : 'Enviar código'}</button>
      </form>
    </main>
  );
}
