import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TechBar } from './TechBar';

describe('TechBar', () => {
  let f: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    f = vi.fn();
    vi.stubGlobal('fetch', f);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('links_both_tools_and_marks_the_current_one', () => {
    f.mockResolvedValue(new Response(null, { status: 401 }));
    render(<TechBar current="painel" />);
    expect(screen.getByRole('link', { name: 'Painel' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Ferramentas' }).getAttribute('href')).toBe('/ferramentas/');
    expect(screen.getByRole('link', { name: 'Ferramentas' }).getAttribute('aria-current')).toBeNull();
  });

  it('shows_the_signed_in_email', async () => {
    f.mockResolvedValue(Response.json({ email: 'gestor@mstiautomacao.com.br' }));
    render(<TechBar current="painel" />);
    expect(await screen.findByText('gestor@mstiautomacao.com.br')).toBeTruthy();
    expect(f).toHaveBeenCalledWith('/auth/me', expect.anything());
  });

  it('logout_posts_and_returns_to_the_login', async () => {
    f.mockResolvedValueOnce(Response.json({ email: 'gestor@mstiautomacao.com.br' }));
    f.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const go = vi.fn();
    render(<TechBar current="painel" navigate={go} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith('/'));
    expect(f).toHaveBeenLastCalledWith('/auth/logout', expect.objectContaining({ method: 'POST' }));
  });

  it('shows_meu_desempenho_only_for_support', async () => {
    f.mockResolvedValue(Response.json({ email: 'victor@mstiautomacao.com.br', suporte: true }));
    render(<TechBar current="desempenho" />);
    const link = await screen.findByRole('link', { name: 'Meu desempenho' });
    expect(link.getAttribute('href')).toBe('/painel/desempenho');
    expect(link.getAttribute('aria-current')).toBe('page');
  });

  it('hides_meu_desempenho_outside_support', async () => {
    f.mockResolvedValue(Response.json({ email: 'rafael@mstiautomacao.com.br', suporte: false }));
    render(<TechBar current="painel" />);
    await screen.findByText('rafael@mstiautomacao.com.br');
    expect(screen.queryByRole('link', { name: 'Meu desempenho' })).toBeNull();
  });

  it('shows_team_link_only_for_managers', async () => {
    f.mockResolvedValue(Response.json({ email: 'kaue@mstiautomacao.com.br', suporte: false, gestor: true }));
    render(<TechBar current="equipe" />);
    const link = await screen.findByRole('link', { name: 'Desempenho da equipe' });
    expect(link.getAttribute('href')).toBe('/painel/equipe');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('link', { name: 'Meu desempenho' })).toBeNull();
  });

  it('support_member_does_not_see_team_link', async () => {
    f.mockResolvedValue(Response.json({ email: 'victor@mstiautomacao.com.br', suporte: true, gestor: false }));
    render(<TechBar current="painel" />);
    await screen.findByRole('link', { name: 'Meu desempenho' });
    expect(screen.queryByRole('link', { name: 'Desempenho da equipe' })).toBeNull();
  });
});
