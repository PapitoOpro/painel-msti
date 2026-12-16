import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Novidade, NovidadesView } from '../types';
import { matches, Novidades } from './Novidades';

const item = (id: string, over: Partial<Novidade> = {}): Novidade => ({
  id,
  title: `Release PDV 4.26${id}`,
  expedicao: 'Expedição 2026 Food PDV',
  when: '2026-02-11T18:09:00Z',
  url: `https://tdn.totvs.com/pages/viewpage.action?pageId=${id}`,
  topics: [],
  foundAt: null,
  nova: false,
  ...over,
});
const view: NovidadesView = {
  updatedAt: '2026-12-16T13:05:00Z',
  error: null,
  items: [item('02', { nova: true, topics: [{ kind: 'Inovação', title: '30442000 DFOODCHEF-7017 DT PDV - Nova emissão de NFC-e em contingência.', url: 'https://tdn.totvs.com/pages/viewpage.action?pageId=21' }] }), item('01', { topics: [{ kind: 'Manutenção', title: 'Comanda - Correção na impressão', url: 'https://tdn.totvs.com/pages/viewpage.action?pageId=11' }] }), item('03')],
};

describe('Novidades', () => {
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
  const reply = (api: () => Response) =>
    f.mockImplementation(async (url: string) => (url === '/auth/me' ? Response.json({ email: 'victor@mstiautomacao.com.br' }) : api()));

  it('lists_releases_with_link_to_tdn_and_marks_new_ones', async () => {
    reply(() => Response.json(view));
    render(<Novidades navigate={go} />);
    const link = await screen.findByRole('link', { name: 'Release PDV 4.2602' });
    expect(link.getAttribute('href')).toBe('https://tdn.totvs.com/pages/viewpage.action?pageId=02');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getAllByText('nova')).toHaveLength(1);
    const dt = screen.getByRole('link', { name: 'Nova emissão de NFC-e em contingência' });
    expect(dt.getAttribute('href')).toBe('https://tdn.totvs.com/pages/viewpage.action?pageId=21');
    const row = dt.closest('li')!;
    expect(row.querySelector('.news__area')!.textContent).toBe('PDV');
    expect(row.querySelector('.news__codes')!.textContent).toBe('30442000 · DFOODCHEF-7017');
    expect(screen.getByRole('heading', { name: 'Inovações 1' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Correções 1' })).toBeTruthy();
    expect(screen.getByText('Os documentos desta versão ainda não foram publicados no TDN.')).toBeTruthy();
    expect(screen.getByText('TDN lido em 16/12, 10:05')).toBeTruthy();
  });

  it('search_filters_by_title_or_text_ignoring_accents', async () => {
    reply(() => Response.json(view));
    render(<Novidades navigate={go} />);
    const box = await screen.findByRole('searchbox', { name: 'Buscar nas novidades' });
    fireEvent.change(box, { target: { value: 'impressao' } });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Release PDV 4.2601']);
    fireEvent.change(box, { target: { value: 'xyz' } });
    expect(screen.getByText('Nada encontrado para “xyz”.')).toBeTruthy();
  });

  it('only_the_newest_releases_start_open_and_the_rest_show_counts', async () => {
    const many: NovidadesView = {
      ...view,
      items: ['05', '04', '03', '02'].map((id) =>
        item(id, { topics: [{ kind: 'Inovação', title: `DT PDV - Tela ${id}`, url: `u${id}` }, { kind: 'Manutenção', title: `Erro ${id}`, url: `v${id}` }] }),
      ),
    };
    reply(() => Response.json(many));
    render(<Novidades navigate={go} />);
    await screen.findByRole('link', { name: 'Release PDV 4.2605' });
    expect(screen.getByRole('link', { name: 'Tela 05' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tela 04' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Tela 03' })).toBeNull();
    const toggle = screen.getByRole('button', { name: /Ver documentos de Release PDV 4.2603/ });
    expect(toggle.textContent).toContain('1 inovação · 1 correção');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(await screen.findByRole('link', { name: 'Tela 03' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Recolher Release PDV 4.2603/ }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tela 02' } });
    expect(await screen.findByRole('link', { name: 'Tela 02' })).toBeTruthy();
  });

  it('warns_when_tdn_could_not_be_read', async () => {
    reply(() => Response.json({ ...view, error: 'Não foi possível ler o TDN agora.' }));
    render(<Novidades navigate={go} />);
    expect(await screen.findByText(/Não foi possível ler o TDN agora\./)).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3);
  });

  it('without_session_goes_to_login_and_back', async () => {
    reply(() => new Response(null, { status: 401 }));
    render(<Novidades navigate={go} />);
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('/?next=/painel/novidades'));
  });

  it('matches_is_case_and_accent_insensitive', () => {
    expect(matches(item('1', { topics: [{ kind: 'Inovação', title: 'Emissão', url: 'u' }] }), 'EMISSAO')).toBe(true);
    expect(matches(item('1'), '  ')).toBe(true);
    expect(matches(item('1'), 'balança')).toBe(false);
  });
});
