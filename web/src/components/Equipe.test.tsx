import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesempenhoView, MetricView, TeamView } from '../types';
import { Equipe } from './Equipe';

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
const person = (name: string, over: Partial<DesempenhoView> = {}): DesempenhoView => ({
  person: name,
  month: '2026-12',
  metrics: [
    m({ id: 'prazo', value: 95.2 }),
    m({ id: 'reabertura', value: 3, target: 10, kind: 'max' }),
    m({ id: 'primeiraResposta', value: 81, target: 90, situation: 'quase' }),
    m({ id: 'satisfacao', value: null, fewCases: true, situation: null, cases: 2 }),
    m({ id: 'respondidas', value: null, available: false, situation: null, updatedAt: null }),
  ],
  satisfacaoMedia: null,
  lockWarning: false,
  focus: ['primeiraResposta'],
  toFinish: [{ id: 4512, priority: 'Critica', overdueMin: 1080, dueToday: false }],
  ...over,
});
const team: TeamView = { month: '2026-12', people: [person('Gabriela Rocha'), person('Victor')], equipe: person('Equipe', { toFinish: [], focus: [] }),
  variavel: {
    'Gabriela Rocha': { percent: 62.5, pillars: [] },
    Victor: {
      percent: 80,
      pillars: [
        { id: 'chamados', weight: 35, paid: 50, fewCases: false, pending: false, locked: false },
        { id: 'satisfacao', weight: 30, paid: 100, fewCases: true, pending: false, locked: false },
        { id: 'atendimento', weight: 25, paid: 0, fewCases: false, pending: false, locked: true },
        { id: 'qualidade', weight: 10, paid: 100, fewCases: false, pending: true, locked: false },
      ],
    },
  },
  mediaVariavel: 71.3,
};

describe('Equipe', () => {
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
    f.mockImplementation(async (url: string) => (url === '/auth/me' ? Response.json({ email: 'rafael@mstiautomacao.com.br', gestor: true }) : api()));

  it('table_has_one_row_per_person_plus_team', async () => {
    reply(() => Response.json(team));
    render(<Equipe navigate={go} />);
    await screen.findByRole('heading', { name: /Desempenho da equipe · dezembro/ });
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('th')!.textContent)).toEqual(['Gabriela Rocha', 'Victor', 'Equipe']);
    const cells = rows[0]!.textContent!;
    expect(cells).toContain('95%');
    expect(cells).toContain('quase lá');
    expect(cells).toContain('poucos casos');
    expect(cells).toContain('—');
  });

  it('clicking_a_name_shows_that_persons_detail', async () => {
    reply(() => Response.json(team));
    render(<Equipe navigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Victor' }));
    expect(screen.getByRole('heading', { name: 'Victor' })).toBeTruthy();
    expect(screen.getByText(/Para terminar:/).parentElement!.textContent).toContain('#4512 Crítica, 2 dias úteis atrasado');
  });

  it('shows_variable_estimate_column_and_team_average', async () => {
    reply(() => Response.json({ ...team, variavel: { ...team.variavel, Victor: null } }));
    render(<Equipe navigate={go} />);
    await screen.findByRole('columnheader', { name: 'Variável (estim.)' });
    const rows = screen.getAllByRole('row').slice(1);
    const last = (i: number) => rows[i]!.querySelector('td:last-child')!.textContent;
    expect(last(0)).toBe('63%');
    expect(last(1)).toBe('—');
    expect(last(2)).toBe('71%');
  });

  it('detail_lists_pillars_with_quality_pending', async () => {
    reply(() => Response.json(team));
    render(<Equipe navigate={go} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Victor' }));
    expect(screen.getByText('Chamados (35%) paga 50%')).toBeTruthy();
    expect(screen.getByText('Satisfação (30%) paga 100% · poucos casos')).toBeTruthy();
    expect(screen.getByText('Atendimento (25%) paga 0% · trava de qualidade')).toBeTruthy();
    expect(screen.getByText('Qualidade e rotina (10%) paga 100% · aguardando avaliação do gestor')).toBeTruthy();
  });

  it('401_redirects_to_login_with_next', async () => {
    reply(() => new Response(null, { status: 401 }));
    render(<Equipe navigate={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/?next=/painel/equipe'));
  });

  it('403_redirects_to_painel', async () => {
    reply(() => new Response(null, { status: 403 }));
    render(<Equipe navigate={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/painel'));
  });
});
