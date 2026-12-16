export type Tool = 'painel' | 'ferramentas' | 'desempenho' | 'equipe' | 'coordenacao' | 'cadastro' | 'novidades';
export type Access = 'suporte' | 'gestor' | 'coordenador' | 'socio' | 'admin';

export type Me = { email: string } & Partial<Record<Access, boolean>>;

export interface ToolLink {
  id: Tool;
  label: string;
  href: string;
  /** What the tool is for, shown on the start page cards. */
  text: string;
  only?: Access;
}

const TOOLS: ToolLink[] = [
  { id: 'painel', label: 'Painel', href: '/painel', text: 'Atendimentos, chamados e telefonia em tempo real, com alertas de prazo.' },
  { id: 'ferramentas', label: 'Ferramentas', href: '/ferramentas/', text: 'Importação de planilhas, consulta NCM/CEST e CNPJ, e a base de conhecimento.' },
  { id: 'novidades', label: 'Novidades TOTVS', href: '/painel/novidades', text: 'Atualizações do Food PDV publicadas pela TOTVS no TDN, com resumo e link.' },
  { id: 'desempenho', label: 'Meu desempenho', href: '/painel/desempenho', text: 'Suas metas do mês e o que falta terminar.', only: 'suporte' },
  { id: 'equipe', label: 'Desempenho da equipe', href: '/painel/equipe', text: 'Metas e variável estimado de cada pessoa do suporte.', only: 'gestor' },
  { id: 'coordenacao', label: 'Minhas metas', href: '/painel/coordenacao', text: 'Estimativa do variável da coordenação e as entregas do mês.', only: 'coordenador' },
  { id: 'coordenacao', label: 'Coordenação', href: '/painel/coordenacao', text: 'Entregas da coordenação e o fechamento ao financeiro.', only: 'socio' },
  { id: 'cadastro', label: 'Cadastro', href: '/painel/cadastro', text: 'Quem entra na área técnica e o que cada pessoa vê.', only: 'admin' },
];

/** Tools this person may open, in menu order. A coordinator who is also a partner gets one entry: "Minhas metas". */
export function toolsFor(me: Me | null): ToolLink[] {
  return TOOLS.filter((t) => !t.only || me?.[t.only]).filter((t, i, all) => all.findIndex((o) => o.id === t.id) === i);
}
