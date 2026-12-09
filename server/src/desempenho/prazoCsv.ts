/**
 * Bom Controle's scheduled "prazo de resolucao" CSV. Its 23 columns are fixed and the free-text ones (title,
 * description, answer) carry line breaks, ";" and HTML without quotes. Each record is therefore found by its
 * last 14 columns, which have a strict shape and always end a line; the free text before them is dropped.
 */

export interface PrazoTicket {
  id: number;
  agent: string;
  priority: string;
  type: string;
  stage: string;
  /** ISO UTC. */
  openedAt: string;
  lastInteractionAt: string;
  concludedAt?: string;
  deleted: boolean;
  reopened: boolean;
}

const HEADER = 'CodigoTicket;';
const SP_OFFSET_MS = 3 * 3_600_000; // America/Sao_Paulo, no DST
const D = String.raw`\d{2}/\d{2}/\d{4} \d{2}:\d{2}:\d{2}`;
const F = String.raw`[^;\r\n]*`;
// ApenasInternoResposta;NomeEtapaAtual;NomeStatusAtual;CodigoCliente;NomeCliente;DataUltimaIteracao;
// QuantidadeIteracoes;DataCriacao;DataPrevisao;DataConclusao;Excluido;DataAbertura;Reaberto;TipoOcorrencia
const TAIL = new RegExp(
  `;(True|False);(${F});${F};\\d*;${F};(${D});\\d+;${D};(?:${D})?;(${D})?;(True|False);(${D});(True|False);(${F})(?=\\r?\\n|$)`,
  'g',
);
// CodigoResponsavel;NomeResponsavel;NomePrioridade;TipoTicket;Prioridade; (both priority columns hold the same name)
const OWNER_SRC = `;(\\d*);(${F});([^;\\r\\n]+);${F};\\3;`;
const OWNER = new RegExp(OWNER_SRC);
const OWNERS = new RegExp(OWNER_SRC, 'g');
const ID = /^\s*(\d+);/;
const DATE = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/;

function toIso(br: string): string {
  const m = DATE.exec(br)!;
  return new Date(Date.UTC(+m[3]!, +m[2]! - 1, +m[1]!, +m[4]!, +m[5]!, +m[6]!) + SP_OFFSET_MS).toISOString();
}

export const isPrazoReport = (csv: string): boolean => csv.replace(/^﻿/, '').startsWith(HEADER);

export function parsePrazoCsv(csv: string): { tickets: PrazoTicket[]; skipped: number } {
  const text = csv.replace(/^﻿/, '');
  const firstBreak = text.indexOf('\n');
  const body = firstBreak < 0 ? '' : text.slice(firstBreak + 1);
  const tickets: PrazoTicket[] = [];
  let skipped = 0;
  let from = 0;
  for (const m of body.matchAll(TAIL)) {
    const head = body.slice(from, m.index);
    from = m.index + m[0].length;
    const id = ID.exec(head);
    // Search from the ";" after the ticket number, so the number itself is never taken for CodigoResponsavel.
    const rest = id ? head.slice(id[0].length - 1) : '';
    const owner = OWNER.exec(rest);
    // Two owner blocks: an earlier record lost its end and ran into this one; neither can be trusted.
    if (!id || !owner || (rest.match(OWNERS)?.length ?? 0) > 1) {
      skipped += 1;
      continue;
    }
    tickets.push({
      id: Number(id[1]),
      agent: owner[2]!.trim(),
      priority: owner[3]!.trim(),
      type: m[8]!.trim(),
      stage: m[2]!.trim(),
      openedAt: toIso(m[6]!),
      lastInteractionAt: toIso(m[3]!),
      ...(m[4] ? { concludedAt: toIso(m[4]) } : {}),
      deleted: m[5] === 'True',
      reopened: m[7] === 'True',
    });
  }
  if (body.slice(from).trim()) skipped += 1;
  return { tickets, skipped };
}
