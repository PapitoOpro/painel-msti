import type { DeliveryId, DeliveryStatus } from './coordStore.js';

export interface FechamentoData {
  /** "AAAA-MM". */
  month: string;
  /** Support members' estimated variable (%), null when a source was missing. */
  pessoas: { name: string; percent: number | null }[];
  media: number;
  coordenador: string | null;
  fatiaEquipe: number;
  entregas: { id: DeliveryId; status: DeliveryStatus; obs: string }[];
  entregasPct: number;
  totalCoord: number;
  sentBy: string;
  sentAt: Date;
}

export interface FechamentoMail {
  subject: string;
  text: string;
  html: string;
}

const DELIVERY: Record<DeliveryId, string> = {
  relatorio: 'Relatório mensal',
  treinamentos: 'Treinamentos da equipe',
  implantacao: 'Prazo de implantação',
  backlog: 'Backlog reduzido',
};
const STATUS: Record<DeliveryStatus, string> = { cumprida: 'cumprida', nao_cumprida: 'não cumprida', pendente: 'pendente' };
const TZ = 'America/Sao_Paulo';

const pct = (n: number | null): string => (n === null ? 'sem dados' : `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function monthLabel(ym: string): string {
  const d = new Date(`${ym}-15T12:00:00Z`);
  return d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: TZ });
}

/** E-mail for finance: percentages only (finance applies the amounts). Names and notes are escaped in the HTML. */
export function buildFechamentoMail(d: FechamentoData): FechamentoMail {
  const mes = monthLabel(d.month);
  const quando = d.sentAt.toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const coordTitle = d.coordenador ? `Coordenação (${d.coordenador})` : 'Coordenação';
  const foot = `Enviado pelo Painel MSTI por ${d.sentBy} em ${quando}. Porcentagens estimadas pelo painel; os valores a pagar são calculados pelo financeiro.`;

  const text = [
    `Fechamento do variável · ${mes}`,
    '',
    'Equipe de suporte (% do variável de cada um)',
    ...d.pessoas.map((p) => `- ${p.name}: ${pct(p.percent)}`),
    `Média da equipe: ${pct(d.media)}`,
    '',
    coordTitle,
    `- Fatia da equipe (vale 50%, metade da média): ${pct(d.fatiaEquipe)}`,
    ...d.entregas.flatMap((e) => [`- ${DELIVERY[e.id]} (12,5%): ${STATUS[e.status]}`, ...(e.obs ? [`  Obs.: ${e.obs}`] : [])]),
    `- Entregas (vale 50%): ${pct(d.entregasPct)}`,
    `Total da coordenação: ${pct(d.totalCoord)}`,
    '',
    foot,
  ].join('\n');

  const td = 'style="padding:4px 12px;border-bottom:1px solid #ddd"';
  const tdR = 'style="padding:4px 12px;border-bottom:1px solid #ddd;text-align:right"';
  const row = (label: string, value: string, bold = false): string =>
    `<tr${bold ? ' style="font-weight:bold"' : ''}><td ${td}>${label}</td><td ${tdR}>${value}</td></tr>`;
  const table = (rows: string[]): string => `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${rows.join('')}</table>`;
  const html = [
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">`,
    `<h2 style="margin:0 0 12px">Fechamento do variável · ${esc(mes)}</h2>`,
    `<h3 style="margin:16px 0 6px">Equipe de suporte</h3>`,
    table([
      ...d.pessoas.map((p) => row(esc(p.name), pct(p.percent))),
      row('Média da equipe', pct(d.media), true),
    ]),
    `<h3 style="margin:16px 0 6px">${esc(coordTitle)}</h3>`,
    table([
      row('Fatia da equipe (vale 50%, metade da média)', pct(d.fatiaEquipe)),
      ...d.entregas.map((e) =>
        row(`${DELIVERY[e.id]} (12,5%)${e.obs ? `<br><small style="color:#666">${esc(e.obs)}</small>` : ''}`, STATUS[e.status]),
      ),
      row('Entregas (vale 50%)', pct(d.entregasPct)),
      row('Total da coordenação', pct(d.totalCoord), true),
    ]),
    `<p style="color:#666;font-size:12px;margin-top:16px">${esc(foot)}</p>`,
    `</div>`,
  ].join('');

  return { subject: `Fechamento do variável · ${mes}`, text, html };
}
