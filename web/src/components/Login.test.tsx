import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Login } from './Login';

const respond = (status: number) => new Response(null, { status });

async function toCodeStep(fetchMock: ReturnType<typeof vi.fn>) {
  fetchMock.mockResolvedValueOnce(respond(204));
  fireEvent.change(screen.getByLabelText(/E-mail corporativo/i), { target: { value: 'gestor@mstiautomacao.com.br' } });
  fireEvent.click(screen.getByRole('button', { name: /Enviar código/i }));
  return screen.findByLabelText(/Código de 6 dígitos/i);
}

describe('Login', () => {
  let f: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    f = vi.fn();
    vi.stubGlobal('fetch', f);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('email_step_shows_heading_and_asks_only_for_the_corporate_email', () => {
    render(<Login onDone={() => undefined} />);
    expect(screen.getByRole('heading', { name: /Entrar na área técnica/i })).toBeTruthy();
    expect(screen.getByLabelText(/E-mail corporativo/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Código de 6 dígitos/i)).toBeNull();
  });

  it('submitting_email_requests_a_code_and_moves_to_the_code_step', async () => {
    render(<Login onDone={() => undefined} />);
    await toCodeStep(f);
    expect(f).toHaveBeenCalledWith('/auth/request', expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'gestor@mstiautomacao.com.br' }) }));
    expect(screen.getByText(/gestor@mstiautomacao.com.br/)).toBeTruthy();
  });

  it('six_digits_submit_automatically_and_call_onDone_on_success', async () => {
    const onDone = vi.fn();
    render(<Login onDone={onDone} />);
    const input = await toCodeStep(f);
    f.mockResolvedValueOnce(respond(204));
    fireEvent.change(input, { target: { value: '123456' } });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(f).toHaveBeenLastCalledWith('/auth/verify', expect.objectContaining({ body: JSON.stringify({ email: 'gestor@mstiautomacao.com.br', code: '123456' }) }));
  });

  it('wrong_code_shows_an_error_and_clears_the_field', async () => {
    render(<Login onDone={() => undefined} />);
    const input = (await toCodeStep(f)) as HTMLInputElement;
    f.mockResolvedValueOnce(respond(401));
    fireEvent.change(input, { target: { value: '000000' } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Código inválido ou expirado/));
    expect(input.value).toBe('');
  });

  it('too_many_attempts_shows_the_wait_message', async () => {
    render(<Login onDone={() => undefined} />);
    const input = await toCodeStep(f);
    f.mockResolvedValueOnce(respond(429));
    fireEvent.change(input, { target: { value: '111111' } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Muitas tentativas/));
  });

  it('code_input_supports_sms_style_autofill_and_numeric_keyboard', async () => {
    render(<Login onDone={() => undefined} />);
    const input = await toCodeStep(f);
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.getAttribute('inputmode')).toBe('numeric');
  });

  it('non_digits_are_stripped_from_the_code', async () => {
    render(<Login onDone={() => undefined} />);
    const input = (await toCodeStep(f)) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '12ab34' } });
    expect(input.value).toBe('1234');
  });

  it('use_another_email_returns_to_the_first_step', async () => {
    render(<Login onDone={() => undefined} />);
    await toCodeStep(f);
    fireEvent.click(screen.getByRole('button', { name: /Usar outro e-mail/i }));
    expect(await screen.findByLabelText(/E-mail corporativo/i)).toBeTruthy();
  });
});
