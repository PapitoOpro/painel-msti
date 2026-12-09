import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesempenhoView, MetricView } from '../types';
import { Desempenho, useDesempenhoApi } from './Desempenho';

const m = (over: Partial<MetricView> & Pick<MetricView, 'id'>): MetricView => ({
  value: 90,
  target: 85,
  kind: 'min',
  cases: 20,
  fewCases: false,
  situation: 'atingida',
  available: true,
  updatedAt: '2026-12-09T10:05:00.000Z',
  ...over,
});

const view = (over: Partial<DesempenhoView> = {}): DesempenhoView => ({
  person: 'Victor',
  month: '2026-12',
  metrics: [
    m({ id: 'prazo', value: 89.4 }),
    m({ id: 'reabertura', value: 4, target: 10, kind: 'max' }),
    m({ id: 'primeiraResposta', value: 81, target: 90, situation: 'quase' }),
    m({ id: 'satisfacao', value: 92 }),
    m({ id: 'respondidas', value: 4, target: 20, situation: 'abaixo' }),
  ],
  satisfacaoMedia: 4.6,
  lockWarning: false,
  focus: ['respondidas', 'primeiraResposta'],
  toFinish: [
    { id: 4512, priority: 'Critica', overdueMin: 1080, dueToday: false },
    { id: 4530, priority: 'Normal', overdueMin: 0, dueToday: true },
  ],
  ...over,
});

describe('Desempenho', () => {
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
  // TechBar also calls /auth/me: each call gets its own response.
  const reply = (desempenho: () => Response) =>
    f.mockImplementation(async (url: string) => (url === '/auth/me' ? Response.json({ email: 'victor@mstiautomacao.com.br', suporte: true }) : desempenho()));
  const show = async (v: DesempenhoView) => {
    reply(() => Response.json(v));
    render(<Desempenho navigate={go} />);
    await screen.findByRole('heading', { name: /Meu desempenho/ });
  };
  const row = (label: string) => screen.getByText(label).closest('li')!;

  it('renders_each_metric_with_value_target_and_situation_label', async () => {
    await show(view());
    expect(row('Chamados no prazo').textContent).toContain('89%');
    expect(row('Chamados no prazo').textContent).toContain('meta 85%');
    expect(row('Chamados no prazo').textContent).toContain('✔');
    expect(row('Reabertura').textContent).toContain('máx 10%');
    expect(row('1ª resposta em até 30 min').textContent).toContain('quase lá');
    expect(row('Pesquisas respondidas').textContent).toContain('abaixo');
    expect(screen.getByText('Qualidade e rotina — avaliada pelo gestor')).toBeTruthy();
    expect(screen.getByText('Prazo medido até a última interação registrada no chamado.')).toBeTruthy();
  });

  it('each_source_shows_its_own_update_time_with_date_when_not_today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T20:00:00Z'));
    try {
      const metrics = view().metrics.map((x) =>
        x.id === 'prazo' || x.id === 'reabertura' ? { ...x, updatedAt: '2026-12-08T10:05:00Z' } : { ...x, updatedAt: '2026-12-09T19:55:00Z' },
      );
      await show(view({ metrics }));
      expect(screen.getByText('Chamados: 08/12 07:05 · Wootdesk: 16:55')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('few_cases_shows_text', async () => {
    await show(view({ metrics: [m({ id: 'prazo', value: null, fewCases: true, situation: null, cases: 3 })] }));
    expect(row('Chamados no prazo').textContent).toContain('poucos casos ainda');
  });

  it('unavailable_shows_sem_dados_agora', async () => {
    await show(view({ metrics: [m({ id: 'satisfacao', value: null, available: false, situation: null, updatedAt: null })] }));
    expect(row('Satisfação (notas 4 e 5)').textContent).toContain('sem dados agora');
  });

  it('no_positive_message_while_some_goal_is_not_met', async () => {
    await show(view({ focus: [] }));
    expect(screen.queryByText('Todas as metas atingidas. Continue assim.')).toBeNull();
  });

  it('lock_warning_text', async () => {
    await show(view({ lockWarning: true }));
    expect(screen.getByText('Com satisfação abaixo de 4,0, esta meta não conta.')).toBeTruthy();
  });

  it('focus_and_to_finish_lists', async () => {
    await show(view());
    expect(screen.getByText(/Onde focar:/).parentElement!.textContent).toContain('Pesquisas respondidas, 1ª resposta em até 30 min');
    const finish = screen.getByText(/Para terminar:/).parentElement!.textContent!;
    expect(finish).toContain('#4512 Crítica, 2 dias úteis atrasado');
    expect(finish).toContain('#4530 Normal, vence hoje');
  });

  it('all_met_shows_positive_message', async () => {
    const allMet = view().metrics.map((x) => ({ ...x, situation: 'atingida' as const }));
    await show(view({ metrics: allMet, focus: [], toFinish: [] }));
    expect(screen.getByText('Todas as metas atingidas. Continue assim.')).toBeTruthy();
    expect(screen.queryByText(/Para terminar:/)).toBeNull();
  });

  it('401_redirects_to_login_with_next', async () => {
    reply(() => new Response(null, { status: 401 }));
    render(<Desempenho navigate={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/?next=/painel/desempenho'));
  });

  it('403_redirects_to_painel', async () => {
    reply(() => new Response(null, { status: 403 }));
    render(<Desempenho navigate={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/painel'));
  });

  it('loads_once_without_a_navigate_prop', async () => {
    reply(() => Response.json(view()));
    render(<Desempenho />);
    await screen.findByRole('heading', { name: /Meu desempenho/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(f.mock.calls.filter(([u]) => u === '/api/desempenho')).toHaveLength(1);
  });
});

describe('useDesempenhoApi', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('failed_resets_after_a_later_successful_load', async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response(null, { status: 500 })).mockResolvedValue(Response.json({ ok: 1 }));
    vi.stubGlobal('fetch', f);
    const { result, rerender } = renderHook(({ n }) => useDesempenhoApi<{ ok: number }>('/api/x', '/painel/x', () => undefined, n), { initialProps: { n: 0 } });
    await waitFor(() => expect(result.current.failed).toBe(true));
    rerender({ n: 1 });
    await waitFor(() => expect(result.current.data).toEqual({ ok: 1 }));
    expect(result.current.failed).toBe(false);
  });
});
