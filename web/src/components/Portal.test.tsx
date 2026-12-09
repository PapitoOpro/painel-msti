import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Portal } from './Portal';

describe('Portal', () => {
  let f: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    f = vi.fn();
    vi.stubGlobal('fetch', f);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('without_session_shows_the_area_login', async () => {
    f.mockResolvedValue(new Response(null, { status: 401 }));
    render(<Portal />);
    expect(await screen.findByRole('heading', { name: /Entrar na área técnica/i })).toBeTruthy();
  });

  it('with_session_shows_both_tools', async () => {
    f.mockResolvedValue(Response.json({ email: 'gestor@mstiautomacao.com.br' }));
    render(<Portal />);
    const painel = await screen.findByRole('link', { name: /Painel de operação/i });
    expect(painel.getAttribute('href')).toBe('/painel');
    expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === '/ferramentas/')).toBe(true);
  });
});
