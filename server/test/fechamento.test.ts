import { describe, expect, it } from 'vitest';
import type { TeamMetas } from '../src/desempenho/coordStore.js';
import { buildFechamentoMail, type FechamentoData } from '../src/desempenho/fechamento.js';

const metas: TeamMetas = {
  Victor: {
    prazo: { value: 91, situation: 'atingida', fewCases: false },
    reabertura: { value: 4, situation: 'atingida', fewCases: false },
    primeiraResposta: { value: 88, situation: 'quase', fewCases: false },
    satisfacao: { value: 95, situation: 'atingida', fewCases: false },
    respondidas: { value: null, situation: null, fewCases: true },
  },
};

const base: FechamentoData = {
  month: '2026-12',
  pessoas: [
    { name: 'Rildo', percent: 60 },
    { name: 'Victor', percent: 90 },
  ],
  media: 75,
  coordenador: 'Rafael',
  fatiaEquipe: 37.5,
  entregas: [{ id: 'relatorio', status: 'cumprida', obs: '' }],
  entregasPct: 12.5,
  totalCoord: 50,
  sentBy: 'Marcos',
  sentAt: new Date('2027-01-05T10:00:00-03:00'),
  metas,
};

const lineOf = (text: string, name: string): string => text.split('\n').find((l) => l.startsWith(`- ${name}:`)) ?? '';

describe('buildFechamentoMail', () => {
  it('html_has_table_per_goal_with_cells', () => {
    const { html } = buildFechamentoMail(base);
    for (const s of ['Equipe de suporte por meta', 'No prazo', 'Reabertura', '1ª resposta', 'Satisfação', 'Respondidas', 'Variável', '91% ✔', '88% quase lá', 'poucos casos', 'Média da equipe']) {
      expect(html).toContain(s);
    }
  });

  it('text_has_one_line_per_person_with_goals', () => {
    const line = lineOf(buildFechamentoMail(base).text, 'Victor');
    expect(line).toContain('no prazo 91% ✔');
    expect(line).toContain('1ª resposta 88% quase lá');
    expect(line).toContain('respondidas poucos casos');
    expect(line).toContain('variável 90%');
  });

  it('person_without_metas_shows_sem_dados', () => {
    const line = lineOf(buildFechamentoMail(base).text, 'Rildo');
    expect(line).toContain('no prazo sem dados');
    expect(line).toContain('variável 60%');
  });

  it('without_metas_keeps_old_layout_and_note', () => {
    const { text, html } = buildFechamentoMail({ ...base, metas: null });
    expect(text).toContain('- Victor: 90%');
    expect(text).toContain('O detalhe por meta não foi guardado para este mês.');
    expect(html).toContain('O detalhe por meta não foi guardado para este mês.');
    expect(html).not.toContain('No prazo');
  });

  it('without_team_sends_only_coordination', () => {
    const { text, html } = buildFechamentoMail({ ...base, pessoas: [], media: null, metas: null, fatiaEquipe: null, entregasPct: 50, totalCoord: null });
    const note = 'Os números da equipe de suporte deste mês não foram guardados pelo painel e não vão neste e-mail.';
    expect(text).toContain(note);
    expect(html).toContain(note);
    expect(text).not.toContain('Média da equipe');
    expect(html).not.toContain('Média da equipe');
    expect(text).not.toContain('O detalhe por meta');
    expect(text).toContain('- Fatia da equipe (vale 50%, metade da média): não guardada');
    expect(text).toContain('- Entregas (vale 50%): 50%');
    expect(text).toContain('Total da coordenação: só as entregas, 50%; falta a fatia da equipe');
    expect(html).toContain('só as entregas, 50%; falta a fatia da equipe');
  });

  it('escapes_names_in_table', () => {
    const { html } = buildFechamentoMail({ ...base, pessoas: [{ name: '<b>X', percent: 50 }], metas: { '<b>X': {} } });
    expect(html).toContain('&#60;b&#62;X');
    expect(html).not.toContain('<b>X');
  });
});
