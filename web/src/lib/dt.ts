/** A TOTVS DT title split for display: "30442000 DFOODCHEF-7017 DT PDV - Erro de valores" -> area, text and codes. */
export interface DtParts {
  /** Module ("PDV", "Comanda", "API"), when the title names one. */
  area: string | null;
  text: string;
  /** Ticket number and issue key, in the order they appear. */
  codes: string[];
}

const TICKET = /^(\d{6,})\b\s*/;
const ISSUE = /^([A-Z][A-Z0-9]+-\d+)\b\s*/;
const NOISE = /^(DT\b|[-–—:]+)\s*/i;
const AREA = /^([\p{L}][\p{L}\d]*(?:\s[\p{L}][\p{L}\d]*)?)\s+[-–—]\s+(.+)$/u;

/** "COMANDA" -> "Comanda"; short acronyms ("PDV", "API", "NFE") stay as they are. */
function areaName(raw: string): string {
  if (raw.length <= 4 || raw !== raw.toUpperCase()) return raw;
  return raw.charAt(0) + raw.slice(1).toLowerCase();
}

export function parseDt(title: string): DtParts {
  let rest = title.trim();
  const codes: string[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (const re of [TICKET, ISSUE, NOISE]) {
      const m = re.exec(rest);
      if (m) {
        if (re !== NOISE) codes.push(m[1]!);
        rest = rest.slice(m[0].length);
        changed = true;
      }
    }
  }
  let area: string | null = null;
  const m = AREA.exec(rest);
  if (m && m[1]!.length <= 20) {
    area = areaName(m[1]!);
    rest = m[2]!;
  }
  const text = rest.replace(/[.\s]+$/, '').trim();
  return { area, text: text ? text.charAt(0).toUpperCase() + text.slice(1) : title.trim(), codes };
}

const GROUP: Record<string, string> = { inovacao: 'Inovações', manutencao: 'Correções' };
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Section heading for a DT kind: "Inovação" -> "Inovações", "Manutenção" -> "Correções"; others as they come. */
export function groupName(kind: string): string {
  return GROUP[fold(kind)] ?? kind;
}

/** Innovations first, then fixes, then anything else in arrival order. */
export function groupOrder(kind: string): number {
  const k = fold(kind);
  return k === 'inovacao' ? 0 : k === 'manutencao' ? 1 : 2;
}

const SINGULAR: Record<string, string> = { inovacao: 'inovação', manutencao: 'correção' };

/** "6 inovações", "1 correção". */
export function countLabel(kind: string, n: number): string {
  const k = fold(kind);
  return `${n} ${n === 1 ? (SINGULAR[k] ?? kind.toLowerCase()) : groupName(kind).toLowerCase()}`;
}
