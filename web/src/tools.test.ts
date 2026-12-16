import { describe, expect, it } from 'vitest';
import { toolsFor } from './tools';

describe('toolsFor', () => {
  it('everyone_gets_painel_ferramentas_and_novidades', () => {
    expect(toolsFor(null).map((t) => t.id)).toEqual(['painel', 'ferramentas', 'novidades']);
  });

  it('adds_screens_by_access_in_menu_order', () => {
    const ids = toolsFor({ email: 'x@mstiautomacao.com.br', suporte: true, gestor: true, admin: true }).map((t) => t.id);
    expect(ids).toEqual(['painel', 'ferramentas', 'novidades', 'desempenho', 'equipe', 'cadastro']);
  });

  it('coordinator_who_is_also_partner_gets_one_minhas_metas', () => {
    const list = toolsFor({ email: 'x@mstiautomacao.com.br', coordenador: true, socio: true }).filter((t) => t.id === 'coordenacao');
    expect(list.map((t) => t.label)).toEqual(['Minhas metas']);
  });
});
