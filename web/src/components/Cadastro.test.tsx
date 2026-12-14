import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PessoaView } from '../types';
import { Cadastro } from './Cadastro';

const VICTOR: PessoaView = {
  email: 'victor@mstiautomacao.com.br',
  name: 'Victor',
  role: 'tecnico',
  suporte: true,
  gestor: false,
  coordenador: false,
  socio: false,
  temSenha: true,
};
const KAUE: PessoaView = { ...VICTOR, email: 'kaue@mstiautomacao.com.br', name: 'Kauê', role: 'apoio', suporte: false, socio: true, temSenha: false };

type Call = [string, RequestInit | undefined];

describe('Cadastro', () => {
  let f: ReturnType<typeof vi.fn>;
  let go: ReturnType<typeof vi.fn<(url: string) => void>>;
  beforeEach(() => {
    f = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/auth/me') return Promise.resolve(Response.json({ email: 'painel@mstiautomacao.com.br', admin: true }));
      if (url === '/api/cadastro' && (!init?.method || init.method === 'GET')) return Promise.resolve(Response.json([VICTOR, KAUE]));
      return Promise.resolve(new Response(null, { status: init?.method === 'POST' ? 201 : 204 }));
    });
    go = vi.fn<(url: string) => void>();
    vi.stubGlobal('fetch', f);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const calls = (method: string): Call[] => (f.mock.calls as Call[]).filter(([, init]) => init?.method === method);
  const listLoads = (): number => (f.mock.calls as Call[]).filter(([url, init]) => url === '/api/cadastro' && !init?.method).length;

  it('lists_people_without_password_value', async () => {
    render(<Cadastro navigate={go} />);
    const row = (await screen.findByText('Victor')).closest('tr')!;
    expect(within(row).getByText('victor@mstiautomacao.com.br')).toBeTruthy();
    expect(within(row).getByText('cadastrada')).toBeTruthy();
    expect(within(row).getByText('Suporte')).toBeTruthy();
    const kaue = screen.getByText('Kauê').closest('tr')!;
    expect(within(kaue).getByText('sem senha')).toBeTruthy();
    expect(within(kaue).getByText('Sócio')).toBeTruthy();
  });

  it('add_posts_form_and_reloads', async () => {
    render(<Cadastro navigate={go} />);
    await screen.findByText('Victor');
    fireEvent.click(screen.getByRole('button', { name: 'Incluir pessoa' }));
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'novo@mstiautomacao.com.br' } });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Novo' } });
    fireEvent.click(screen.getByLabelText(/^Gestor/));
    fireEvent.change(screen.getByLabelText('Senha da caixa'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls('POST')).toHaveLength(1));
    const [url, init] = calls('POST')[0]!;
    expect(url).toBe('/api/cadastro');
    expect(JSON.parse(String(init!.body))).toMatchObject({ email: 'novo@mstiautomacao.com.br', name: 'Novo', role: 'apoio', gestor: true, suporte: false, pass: 'abc' });
    await waitFor(() => expect(listLoads()).toBe(2));
  });

  it('new_person_starts_as_apoio_so_nobody_lands_on_the_support_board_by_mistake', async () => {
    render(<Cadastro navigate={go} />);
    await screen.findByText('Victor');
    fireEvent.click(screen.getByRole('button', { name: 'Incluir pessoa' }));
    expect((screen.getByLabelText('Tipo') as HTMLSelectElement).value).toBe('apoio');
  });

  it('edit_sends_put_without_pass_when_blank', async () => {
    render(<Cadastro navigate={go} />);
    const row = (await screen.findByText('Victor')).closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Editar' }));
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).readOnly).toBe(true);
    fireEvent.click(screen.getByLabelText(/^Coordenador/));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls('PUT')).toHaveLength(1));
    const [url, init] = calls('PUT')[0]!;
    expect(url).toBe('/api/cadastro/victor%40mstiautomacao.com.br');
    const body = JSON.parse(String(init!.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ name: 'Victor', suporte: true, coordenador: true });
    expect(body.pass ?? '').toBe('');
  });

  it('remove_asks_confirmation', async () => {
    render(<Cadastro navigate={go} />);
    const row = (await screen.findByText('Victor')).closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Remover' }));
    const ask = screen.getByRole('alertdialog', { name: 'Remover Victor?' });
    expect(ask.textContent).toContain('perde o acesso');
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancelar' }));
    expect(calls('DELETE')).toHaveLength(0);
    fireEvent.click(within(row).getByRole('button', { name: 'Remover' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sim, remover' }));
    await waitFor(() => expect(calls('DELETE')).toHaveLength(1));
    expect(calls('DELETE')[0]![0]).toBe('/api/cadastro/victor%40mstiautomacao.com.br');
  });

  it('form_opens_in_a_side_panel', async () => {
    render(<Cadastro navigate={go} />);
    await screen.findByText('Victor');
    fireEvent.click(screen.getByRole('button', { name: 'Incluir pessoa' }));
    const panel = screen.getByRole('dialog', { name: 'Incluir pessoa' });
    expect(within(panel).getByLabelText('E-mail')).toBeTruthy();
  });

  it('shows_conflict_message', async () => {
    render(<Cadastro navigate={go} />);
    await screen.findByText('Victor');
    f.mockImplementationOnce(() => Promise.resolve(Response.json({ error: 'exists' }, { status: 409 })));
    fireEvent.click(screen.getByRole('button', { name: 'Incluir pessoa' }));
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'victor@mstiautomacao.com.br' } });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Victor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Esse e-mail já está cadastrado.');
  });

  it('forbidden_goes_back_to_the_painel', async () => {
    f.mockImplementation((url: string) =>
      Promise.resolve(url === '/api/cadastro' ? new Response(null, { status: 403 }) : Response.json({ email: 'victor@mstiautomacao.com.br' })),
    );
    render(<Cadastro navigate={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/painel'));
  });
});
