import type { DeliveryId, DeliveryStatus, MetaSnapshot, TeamMetas } from './coordStore.js';
import type { MetricId } from './service.js';
import type { Situation } from './status.js';

export interface FechamentoData {
  /** "AAAA-MM". */
  month: string;
  /** Support members' estimated variable (%), null when a source was missing. */
  pessoas: { name: string; percent: number | null }[];
  /** Null when the month predates the panel recording the team: the e-mail goes with the coordination deliveries only. */
  media: number | null;
  coordenador: string | null;
  fatiaEquipe: number | null;
  entregas: { id: DeliveryId; status: DeliveryStatus; obs: string }[];
  entregasPct: number;
  totalCoord: number | null;
  sentBy: string;
  sentAt: Date;
  /** Per-goal detail of the month; null when the month was recorded before it existed. */
  metas: TeamMetas | null;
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

const GOALS: { id: MetricId; label: string }[] = [
  { id: 'prazo', label: 'No prazo' },
  { id: 'reabertura', label: 'Reabertura' },
  { id: 'primeiraResposta', label: '1ª resposta' },
  { id: 'satisfacao', label: 'Satisfação' },
  { id: 'respondidas', label: 'Respondidas' },
];
const SITUATION: Record<Situation, string> = { atingida: '✔', quase: 'quase lá', atencao: 'atenção', abaixo: 'abaixo' };
const NO_DETAIL = 'O detalhe por meta não foi guardado para este mês.';
const NO_TEAM = 'Os números da equipe de suporte deste mês não foram guardados pelo painel e não vão neste e-mail.';

const pct = (n: number | null): string => (n === null ? 'sem dados' : `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function cell(m: MetaSnapshot | undefined): string {
  if (m?.fewCases) return 'poucos casos';
  if (!m || m.value === null) return 'sem dados';
  return m.situation ? `${pct(m.value)} ${SITUATION[m.situation]}` : pct(m.value);
}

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

  const metas = d.metas;
  const media = d.media;
  const fatia = d.fatiaEquipe === null ? 'não guardada' : pct(d.fatiaEquipe);
  const total = d.totalCoord === null ? `só as entregas, ${pct(d.entregasPct)}; falta a fatia da equipe` : pct(d.totalCoord);
  const teamText = media === null
    ? ['Equipe de suporte', NO_TEAM]
    : metas
    ? [
        'Equipe de suporte por meta',
        ...d.pessoas.map(
          (p) => `- ${p.name}: ${[...GOALS.map((g) => `${g.label.toLowerCase()} ${cell(metas[p.name]?.[g.id])}`), `variável ${pct(p.percent)}`].join(' · ')}`,
        ),
      ]
    : ['Equipe de suporte (% do variável de cada um)', ...d.pessoas.map((p) => `- ${p.name}: ${pct(p.percent)}`)];
  const teamTail = media === null ? [] : [`Média da equipe: ${pct(media)}`, ...(metas ? [] : [NO_DETAIL])];

  const text = [
    `Fechamento do variável · ${mes}`,
    '',
    ...teamText,
    ...teamTail,
    '',
    coordTitle,
    `- Fatia da equipe (vale 50%, metade da média): ${fatia}`,
    ...d.entregas.flatMap((e) => [`- ${DELIVERY[e.id]} (12,5%): ${STATUS[e.status]}`, ...(e.obs ? [`  Obs.: ${e.obs}`] : [])]),
    `- Entregas (vale 50%): ${pct(d.entregasPct)}`,
    `Total da coordenação: ${total}`,
    '',
    foot,
  ].join('\n');

  const td = 'style="padding:4px 12px;border-bottom:1px solid #ddd"';
  const tdR = 'style="padding:4px 12px;border-bottom:1px solid #ddd;text-align:right"';
  const row = (label: string, value: string, bold = false): string =>
    `<tr${bold ? ' style="font-weight:bold"' : ''}><td ${td}>${label}</td><td ${tdR}>${value}</td></tr>`;
  const table = (rows: string[]): string => `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${rows.join('')}</table>`;
  const th = 'style="padding:4px 12px;border-bottom:2px solid #999;text-align:left"';
  const teamHtml = media === null
    ? [`<h3 style="margin:16px 0 6px">Equipe de suporte</h3>`, `<p style="color:#666;font-size:12px">${NO_TEAM}</p>`]
    : metas
    ? [
        `<h3 style="margin:16px 0 6px">Equipe de suporte por meta</h3>`,
        table([
          `<tr>${['Pessoa', ...GOALS.map((g) => g.label), 'Variável'].map((h) => `<th ${th}>${h}</th>`).join('')}</tr>`,
          ...d.pessoas.map(
            (p) => `<tr><td ${td}>${esc(p.name)}</td>${GOALS.map((g) => `<td ${td}>${cell(metas[p.name]?.[g.id])}</td>`).join('')}<td ${tdR}>${pct(p.percent)}</td></tr>`,
          ),
          `<tr style="font-weight:bold"><td ${td}>Média da equipe</td>${GOALS.map(() => `<td ${td}></td>`).join('')}<td ${tdR}>${pct(media)}</td></tr>`,
        ]),
      ]
    : [
        `<h3 style="margin:16px 0 6px">Equipe de suporte</h3>`,
        table([...d.pessoas.map((p) => row(esc(p.name), pct(p.percent))), row('Média da equipe', pct(media), true)]),
        `<p style="color:#666;font-size:12px">${NO_DETAIL}</p>`,
      ];
  const html = [
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">`,
    `<h2 style="margin:0 0 12px">Fechamento do variável · ${esc(mes)}</h2>`,
    ...teamHtml,
    `<h3 style="margin:16px 0 6px">${esc(coordTitle)}</h3>`,
    table([
      row('Fatia da equipe (vale 50%, metade da média)', fatia),
      ...d.entregas.map((e) =>
        row(`${DELIVERY[e.id]} (12,5%)${e.obs ? `<br><small style="color:#666">${esc(e.obs)}</small>` : ''}`, STATUS[e.status]),
      ),
      row('Entregas (vale 50%)', pct(d.entregasPct)),
      row('Total da coordenação', total, true),
    ]),
    `<p style="color:#666;font-size:12px;margin-top:16px">${esc(foot)}</p>`,
    `</div>`,
  ].join('');

  return { subject: `Fechamento do variável · ${mes}`, text, html };
}
