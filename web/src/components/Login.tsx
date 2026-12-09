import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useRef, useState, type FormEvent } from 'react';
import { Backdrop } from './Backdrop';

const TOO_MANY = 'Muitas tentativas. Aguarde alguns minutos.';
const CODE_LENGTH = 6;

type Step = 'email' | 'code';

const post = (url: string, body: unknown): Promise<Response> =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export function Login({ onDone }: { onDone: () => void }) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);

  async function requestCode(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await post('/auth/request', { email });
      if (res.status === 429) setError(TOO_MANY);
      else setStep('code');
    } catch {
      setError('Não foi possível conectar. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(value: string): Promise<void> {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await post('/auth/verify', { email, code: value });
      if (res.status === 204) return onDone();
      setError(res.status === 429 ? TOO_MANY : 'Código inválido ou expirado.');
    } catch {
      setError('Não foi possível conectar. Tente novamente.');
    }
    setCode('');
    setShake((n) => n + 1);
    setBusy(false);
    codeInput.current?.focus();
  }

  function onCodeChange(raw: string): void {
    const digits = raw.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    if (digits.length === CODE_LENGTH) void verify(digits);
  }

  const slide = (dir: 1 | -1) =>
    reduce
      ? { initial: false as const }
      : {
          initial: { opacity: 0, x: 18 * dir },
          animate: { opacity: 1, x: 0 },
          exit: { opacity: 0, x: -18 * dir },
          transition: { duration: 0.18 },
        };

  return (
    <main className="login">
      <Backdrop />
      <motion.section
        className="login__card"
        initial={reduce ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="logo-tile logo-tile--lg">
          <img src="/logo.svg" alt="MSTI do Brasil" />
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {step === 'email' ? (
            <motion.form key="email" className="login__form" onSubmit={(e) => void requestCode(e)} {...slide(1)}>
              <h1>Entrar na área técnica</h1>
              <p className="login__lead">Informe seu e-mail corporativo. Enviaremos um código de 6 dígitos.</p>
              <label>
                E-mail corporativo
                <input type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              {error && <p role="alert">{error}</p>}
              <button type="submit" disabled={busy}>
                Enviar código
              </button>
            </motion.form>
          ) : (
            <motion.form
              key="code"
              className="login__form"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.length === CODE_LENGTH) void verify(code);
              }}
              {...slide(1)}
            >
              <h1>Digite o código</h1>
              <p className="login__lead">
                Enviamos um código para <b>{email}</b>. Ele vale por 10 minutos.
              </p>
              <div className="otp">
                <input
                  ref={codeInput}
                  className="otp__input"
                  aria-label="Código de 6 dígitos"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={CODE_LENGTH}
                  value={code}
                  onChange={(e) => onCodeChange(e.target.value)}
                />
                {/* only the boxes shake (keyed); the input stays mounted so focus is never lost */}
                <motion.div
                  key={shake}
                  className="otp__boxes"
                  animate={reduce || shake === 0 ? undefined : { x: [0, -9, 9, -6, 6, 0] }}
                  transition={{ duration: 0.35 }}
                >
                  {Array.from({ length: CODE_LENGTH }, (_, i) => (
                    <span key={i} className={`otp__box${i === code.length ? ' otp__box--active' : ''}`} aria-hidden="true">
                      {code[i] && (
                        <motion.span key={`${i}-${code[i]}`} initial={reduce ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.12 }}>
                          {code[i]}
                        </motion.span>
                      )}
                    </span>
                  ))}
                </motion.div>
              </div>
              {error && <p role="alert">{error}</p>}
              <button type="submit" disabled={busy || code.length < CODE_LENGTH}>
                Entrar
              </button>
              <button
                type="button"
                className="link"
                onClick={() => {
                  setStep('email');
                  setCode('');
                  setError(null);
                }}
              >
                Usar outro e-mail
              </button>
            </motion.form>
          )}
        </AnimatePresence>
      </motion.section>
    </main>
  );
}
