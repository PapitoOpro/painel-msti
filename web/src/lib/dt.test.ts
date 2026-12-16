import { describe, expect, it } from 'vitest';
import { countLabel, groupName, groupOrder, parseDt } from './dt';

describe('parseDt', () => {
  it('splits_ticket_issue_area_and_text', () => {
    expect(parseDt('30442000 DFOODCHEF-7017 DT PDV - Erro de Valores Divergentes na Emissão de uma NFe referenciada')).toEqual({
      area: 'PDV',
      text: 'Erro de Valores Divergentes na Emissão de uma NFe referenciada',
      codes: ['30442000', 'DFOODCHEF-7017'],
    });
    expect(parseDt('30652482 DFOODCHEF-7282 DT COMANDA - Erro ao lançar item pela quantidade + e inserir observação')).toEqual({
      area: 'Comanda',
      text: 'Erro ao lançar item pela quantidade + e inserir observação',
      codes: ['30652482', 'DFOODCHEF-7282'],
    });
  });

  it('handles_issue_first_and_dashes_between_parts', () => {
    expect(parseDt('DFOODCHEF-6536 - DT Comanda - Compatibilidade com as versões do Android 16 e 17')).toEqual({
      area: 'Comanda',
      text: 'Compatibilidade com as versões do Android 16 e 17',
      codes: ['DFOODCHEF-6536'],
    });
    expect(parseDt('30456702 DFOODCHEF-7043 PDV - ENTREGA - Não imprime Conferencia de Conta do Cliente do ifood')).toMatchObject({
      area: 'PDV',
      text: 'ENTREGA - Não imprime Conferencia de Conta do Cliente do ifood',
    });
  });

  it('plain_titles_keep_their_text_and_drop_the_final_period', () => {
    expect(parseDt('Comanda - Recebimento parcial de itens na comanda eletrônica.')).toEqual({
      area: 'Comanda',
      text: 'Recebimento parcial de itens na comanda eletrônica',
      codes: [],
    });
    expect(parseDt('DFOODCHEF-7175 - DT Migração do Integrations Hub para a conta Food Services')).toEqual({
      area: null,
      text: 'Migração do Integrations Hub para a conta Food Services',
      codes: ['DFOODCHEF-7175'],
    });
    expect(parseDt('DT')).toEqual({ area: null, text: 'DT', codes: [] });
  });
});

describe('groups', () => {
  it('names_and_orders_the_kinds', () => {
    expect(groupName('Inovação')).toBe('Inovações');
    expect(groupName('Manutenção')).toBe('Correções');
    expect(groupName('Outros')).toBe('Outros');
    expect([countLabel('Inovação', 6), countLabel('Manutenção', 1), countLabel('Manutenção', 3)]).toEqual(['6 inovações', '1 correção', '3 correções']);
    expect(['Outros', 'Manutenção', 'Inovação'].sort((a, b) => groupOrder(a) - groupOrder(b))).toEqual(['Inovação', 'Manutenção', 'Outros']);
  });
});
