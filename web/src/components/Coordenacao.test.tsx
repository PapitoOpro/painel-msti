import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoordView } from '../types';
import { Coordenacao } from './Coordenacao';

const view = (over: Partial<CoordView> = {}): CoordView => ({
  month: '2026-12',
  months: ['2026-12', '2026-11'],
  equipe: { media: 71.3, at: '2026-12-09T10:00:00.000Z' },
  entregas: [
    { id: 'relatorio', status: 'cumprida', obs: 'Enviado dia 5', by: 'Rafael', at: '2026-12-08T15:00:00.000Z' },
    { id: 'treinamentos', status: 'pendente', obs: '', by: null, at: null },
    { id: 'implantacao', status: 'nao_cumprida', obs: '', by: 'Rafael', at: '2026-12-08T15:00:00.000Z' },
    { id: 'backlog', status: 'pendente', obs: '', by: null, at: null },
  ],
  backlog: { count: 7, at: null, previous: 9, ajuste: false },
  estimativa: 47.8,
  pendente: 25,
  canMark: false,
  canSend: false,
  envio: null,
  envioSemEquipe: false,
  ...over,
});

describe('Coordenacao', () => {
  let f: ReturnType<typeof vi.fn>;
  let go: ReturnType<typeof vi.fn<(url: string) => void>>;
  beforeEach(() => {
    f = vi.fn();
    go = vi.fn<(url: string) => void>();
    vi.stubGlobal('fetch', f);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const reply = (api: (url: string, init?: RequestInit) => Response) =>
    f.mockImplementation(async (url: string, init?: RequestInit) => (url === '/auth/me' ? Response.json({ email: 'x@mstiautomacao.com.br', coordenador: true }) : api(url, init)));

  it('shows_estimate_pending_and_deliveries', async () => {
    reply(() => Response.json(view()));
    render(<Coordenacao navigate={go} />);
    await screen.findByRole('heading', { name: 'Metas da coordenação · dezembro' });
    const part = (label: string) => screen.getByText(label).closest('li')!.textContent;
    expect(part('Total')).toBe('Totalvale 100% · até agora 47,8%');
    expect(part('Fatia da equipe')).toBe('Fatia da equipevale 50% · até agora 35,3% (média do time 71,3%)');
    expect(part('Entregas')).toBe('Entregasvale 50% · até agora 12,5% (1 de 4 cumpridas)');
    expect(screen.getByText('Relatório mensal (12,5%)')).toBeTruthy();
    expect(screen.getByText('✔ cumprida')).toBeTruthy();
    expect(screen.getByText('✘ não cumprida')).toBeTruthy();
    expect(screen.getAllByText('· Rafael, 08/12')).toHaveLength(2);
    expect(screen.getByText(/7 antigos agora \(eram 9 no fim de novembro\)/)).toBeTruthy();
    expect(screen.getByText(/Estimativa, não é o cálculo oficial/)).toBeTruthy();
  });

  it('shows_no_data_and_adjustment_month', async () => {
    reply(() => Response.json(view({ estimativa: null, pendente: 0, backlog: { count: 7, at: null, previous: null, ajuste: true } })));
    render(<Coordenacao navigate={go} />);
    await screen.findAllByText(/sem dados agora/);
    expect(screen.getByText('Total').closest('li')!.textContent).toBe('Totalvale 100% · até agora sem dados agora');
    expect(screen.getByText('Entregas').closest('li')!.textContent).toContain('até agora 12,5%');
    expect(screen.getByText(/sem dado do mês anterior/)).toBeTruthy();
    expect(screen.getByText(/mês de ajuste/)).toBeTruthy();
  });

  it('save_shows_only_after_a_change', async () => {
    reply(() => Response.json(view({ canMark: true })));
    render(<Coordenacao navigate={go} />);
    const row = (await screen.findByText('Treinamentos da equipe (12,5%)')).closest('li')!;
    const save = () => Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'Salvar');
    expect(save()).toBeUndefined();
    fireEvent.click(Array.from(row.querySelectorAll('button')).find((b) => b.textContent === '✔ cumprida')!);
    expect(save()).toBeTruthy();
    fireEvent.click(Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'pendente')!);
    expect(save()).toBeUndefined();
  });

  it('coordinator_has_no_mark_buttons', async () => {
    reply(() => Response.json(view()));
    render(<Coordenacao navigate={go} />);
    await screen.findByText('Relatório mensal (12,5%)');
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('partner_marks_delivery_with_put_and_reloads', async () => {
    reply((_url, init) => (init?.method === 'PUT' ? new Response(null, { status: 204 }) : Response.json(view({ canMark: true }))));
    render(<Coordenacao navigate={go} />);
    await screen.findByText('Treinamentos da equipe (12,5%)');
    const row = screen.getByText('Treinamentos da equipe (12,5%)').closest('li')!;
    const [cumprida] = Array.from(row.querySelectorAll('button')).filter((b) => b.textContent === '✔ cumprida');
    expect(row.querySelector('button[aria-pressed="true"]')!.textContent).toBe('pendente');
    fireEvent.click(cumprida!);
    fireEvent.change(row.querySelector('input')!, { target: { value: 'Feito' } });
    fireEvent.click(Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'Salvar')!);
    await waitFor(() => expect(f.mock.calls.filter(([u]) => u === '/api/desempenho/coordenacao')).toHaveLength(2));
    const put = f.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(put[0]).toBe('/api/desempenho/coordenacao/entregas');
    expect(JSON.parse(put[1].body)).toEqual({ mes: '2026-12', entrega: 'treinamentos', status: 'cumprida', obs: 'Feito' });
  });

  it('save_failure_shows_message_and_keeps_screen', async () => {
    reply((_url, init) => (init?.method === 'PUT' ? new Response(null, { status: 403 }) : Response.json(view({ canMark: true }))));
    render(<Coordenacao navigate={go} />);
    const row = (await screen.findByText('Treinamentos da equipe (12,5%)')).closest('li')!;
    fireEvent.change(row.querySelector('input')!, { target: { value: 'Em andamento' } });
    fireEvent.click(Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'Salvar')!);
    expect(await screen.findByText('Não foi possível salvar. Tente de novo.')).toBeTruthy();
    expect(go).not.toHaveBeenCalled();
  });

  it('switches_to_previous_month', async () => {
    reply((url) => Response.json(url.includes('mes=2026-11') ? view({ month: '2026-11', months: ['2026-12', '2026-11'] }) : view()));
    render(<Coordenacao navigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver novembro' }));
    await screen.findByRole('heading', { name: 'Metas da coordenação · novembro' });
    expect(f).toHaveBeenCalledWith('/api/desempenho/coordenacao?mes=2026-11', expect.anything());
    expect(screen.getByRole('button', { name: 'Ver dezembro' })).toBeTruthy();
  });

  it('previous_month_backlog_compares_with_the_month_before_it', async () => {
    reply((url) => Response.json(url.includes('mes=2026-11') ? view({ month: '2026-11' }) : view()));
    render(<Coordenacao navigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver novembro' }));
    await screen.findByRole('heading', { name: 'Metas da coordenação · novembro' });
    expect(screen.getByText(/eram 9 no fim de outubro/)).toBeTruthy();
  });

  it('previous_month_backlog_says_end_of_displayed_month', async () => {
    reply((url) => Response.json(url.includes('mes=2026-11') ? view({ month: '2026-11' }) : view()));
    render(<Coordenacao navigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver novembro' }));
    await screen.findByRole('heading', { name: 'Metas da coordenação · novembro' });
    expect(screen.getByText(/7 antigos no fim de novembro \(eram 9 no fim de outubro\)/)).toBeTruthy();
    expect(screen.queryByText(/antigos agora/)).toBeNull();
  });

  it('january_backlog_compares_with_december', async () => {
    reply(() => Response.json(view({ month: '2027-01', months: ['2027-01', '2026-12'] })));
    render(<Coordenacao navigate={go} />);
    expect(await screen.findByText(/eram 9 no fim de dezembro/)).toBeTruthy();
  });

  it('saving_in_the_previous_month_reloads_that_month', async () => {
    reply((url, init) =>
      init?.method === 'PUT' ? new Response(null, { status: 204 }) : Response.json(url.includes('mes=2026-11') ? view({ month: '2026-11', canMark: true }) : view({ canMark: true })),
    );
    render(<Coordenacao navigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver novembro' }));
    await screen.findByRole('heading', { name: 'Metas da coordenação · novembro' });
    const row = screen.getByText('Treinamentos da equipe (12,5%)').closest('li')!;
    fireEvent.change(row.querySelector('input')!, { target: { value: 'Em andamento' } });
    fireEvent.click(Array.from(row.querySelectorAll('button')).find((b) => b.textContent === 'Salvar')!);
    await waitFor(() => expect(f.mock.calls.filter(([u]) => u === '/api/desempenho/coordenacao?mes=2026-11')).toHaveLength(2));
    const put = f.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(put[1].body).mes).toBe('2026-11');
    expect(f.mock.calls.at(-1)![0]).toBe('/api/desempenho/coordenacao?mes=2026-11');
  });

  it('obs_is_rendered_as_text', async () => {
    const v = view();
    v.entregas[0]!.obs = '<b>x</b>';
    reply(() => Response.json(v));
    render(<Coordenacao navigate={go} />);
    expect(await screen.findByText('<b>x</b>')).toBeTruthy();
    expect(document.querySelector('.coord__obs b')).toBeNull();
  });

  it('redirects_on_401_and_403', async () => {
    reply(() => new Response(null, { status: 401 }));
    const first = render(<Coordenacao navigate={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/?next=/painel/coordenacao'));
    first.unmount();
    reply(() => new Response(null, { status: 403 }));
    render(<Coordenacao navigate={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/painel'));
  });

  describe('fechamento ao financeiro', () => {
    const fechado = (over: Partial<CoordView> = {}): CoordView =>
      view({
        month: '2026-11',
        canMark: true,
        canSend: true,
        entregas: view().entregas.map((d) => (d.status === 'pendente' ? { ...d, status: 'cumprida' as const } : d)),
        ...over,
      });

    it('hidden_without_can_send', async () => {
      reply(() => Response.json(view()));
      render(<Coordenacao navigate={go} />);
      await screen.findByRole('heading', { name: 'Metas da coordenação · dezembro' });
      expect(screen.queryByRole('button', { name: 'Enviar ao financeiro' })).toBeNull();
    });

    it('blocked_while_deliveries_pending', async () => {
      reply(() => Response.json(view({ month: '2026-11', canSend: true })));
      render(<Coordenacao navigate={go} />);
      const btn = await screen.findByRole('button', { name: 'Enviar ao financeiro' });
      expect((btn as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText('Marque as 2 entregas pendentes antes de enviar.')).toBeTruthy();
    });

    it('blocked_without_team_average', async () => {
      reply(() => Response.json(fechado({ equipe: { media: null, at: null }, estimativa: null })));
      render(<Coordenacao navigate={go} />);
      const btn = await screen.findByRole('button', { name: 'Enviar ao financeiro' });
      expect((btn as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getAllByText('Sem a média da equipe guardada para este mês.').length).toBeGreaterThan(0);
    });

    it('month_before_team_records_can_send_without_team', async () => {
      reply(() => Response.json(fechado({ equipe: { media: null, at: null }, estimativa: null, envioSemEquipe: true })));
      render(<Coordenacao navigate={go} />);
      const btn = await screen.findByRole('button', { name: 'Enviar ao financeiro' });
      expect((btn as HTMLButtonElement).disabled).toBe(false);
      expect(screen.getByText('O painel não guardou os números da equipe neste mês: o e-mail vai só com as entregas da coordenação.')).toBeTruthy();
      expect(screen.queryByText('Sem a média da equipe guardada para este mês.')).toBeNull();
    });

    const PREVIEW = '/api/desempenho/coordenacao/fechamento/preview';
    const SEND = '/api/desempenho/coordenacao/fechamento';
    const preview = { to: 'financeiro@mstiautomacao.com.br', cc: 'marcos@mstiautomacao.com.br', subject: 'Fechamento do variável · novembro de 2026', html: '<p>tabela</p>', versao: 'v1' };
    const posted = (): boolean => f.mock.calls.some(([u, i]) => u === SEND && (i as RequestInit | undefined)?.method === 'POST');

    it('shows_preview_before_sending', async () => {
      reply((url) => (url === PREVIEW ? Response.json(preview) : Response.json(fechado())));
      render(<Coordenacao navigate={go} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar ao financeiro' }));
      await screen.findByText('Assunto: Fechamento do variável · novembro de 2026');
      expect(screen.getByText('Para: financeiro@mstiautomacao.com.br · cópia: marcos@mstiautomacao.com.br')).toBeTruthy();
      const frame = screen.getByTitle('Prévia do e-mail') as HTMLIFrameElement;
      expect(frame.getAttribute('sandbox')).toBe('');
      expect(frame.getAttribute('srcdoc')).toBe('<p>tabela</p>');
      expect(posted()).toBe(false);
    });

    it('sends_and_reloads', async () => {
      let sent = false;
      reply((url, init) => {
        if (url === PREVIEW) return Response.json(preview);
        if (url === SEND && init?.method === 'POST') {
          sent = true;
          return new Response(null, { status: 204 });
        }
        return Response.json(fechado(sent ? { envio: { by: 'Marcos', at: '2026-12-02T13:00:00.000Z' } } : {}));
      });
      render(<Coordenacao navigate={go} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar ao financeiro' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Confirmar envio' }));
      expect((await screen.findByRole('status')).textContent).toBe('Enviado ao financeiro.');
      const call = f.mock.calls.find(([u, i]) => u === SEND && (i as RequestInit | undefined)?.method === 'POST')!;
      expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ versao: 'v1' });
      await screen.findByText('Enviado por Marcos em 02/12, 10:00.');
      expect(screen.getByRole('button', { name: 'Enviar de novo' })).toBeTruthy();
      expect(screen.queryByTitle('Prévia do e-mail')).toBeNull();
    });

    it('cancel_closes_preview', async () => {
      reply((url) => (url === PREVIEW ? Response.json(preview) : Response.json(fechado())));
      render(<Coordenacao navigate={go} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar ao financeiro' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
      expect(screen.queryByTitle('Prévia do e-mail')).toBeNull();
      expect(posted()).toBe(false);
    });

    it('resend_warns_in_preview', async () => {
      reply((url) => (url === PREVIEW ? Response.json(preview) : Response.json(fechado({ envio: { by: 'Marcos', at: '2026-12-02T13:00:00.000Z' } }))));
      render(<Coordenacao navigate={go} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar de novo' }));
      await screen.findByText('Já enviado por Marcos em 02/12, 10:00; confirmar envia de novo.');
      expect(posted()).toBe(false);
    });

    it('preview_error_shows_message', async () => {
      reply((url) => (url === PREVIEW ? Response.json({ error: 'entregas_pendentes' }, { status: 409 }) : Response.json(fechado())));
      render(<Coordenacao navigate={go} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar ao financeiro' }));
      expect((await screen.findByRole('alert')).textContent).toBe('Ainda há entregas pendentes neste mês.');
      expect(screen.queryByTitle('Prévia do e-mail')).toBeNull();
    });

    it('stale_preview_closes_and_asks_to_reopen', async () => {
      reply((url) => (url === PREVIEW ? Response.json(preview) : url === SEND ? Response.json({ error: 'previa_desatualizada' }, { status: 409 }) : Response.json(fechado())));
      render(<Coordenacao navigate={go} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar ao financeiro' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Confirmar envio' }));
      expect((await screen.findByRole('alert')).textContent).toBe('O fechamento mudou desde a prévia. Abra a prévia de novo.');
      expect(screen.queryByTitle('Prévia do e-mail')).toBeNull();
    });

    it('shows_send_failure', async () => {
      reply((url) => (url === PREVIEW ? Response.json(preview) : url === SEND ? Response.json({ error: 'send_failed' }, { status: 502 }) : Response.json(fechado())));
      render(<Coordenacao navigate={go} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar ao financeiro' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Confirmar envio' }));
      expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível enviar. Tente de novo.');
    });
  });
});
