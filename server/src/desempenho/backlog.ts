import type { WebTicket } from '../collectors/bomcontroleWeb.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** Chamados abertos há mais de 7 dias corridos, fora de etapas fechadas e de projetos conhecidos. */
export function countBacklog(
  tickets: WebTicket[],
  projectIds: Set<number>,
  closedStages: string[],
  now: Date,
): number {
  const closed = new Set(closedStages.map((s) => s.toLowerCase()));
  let count = 0;
  for (const ticket of tickets) {
    if (closed.has(ticket.stage.toLowerCase())) continue;
    if (projectIds.has(ticket.id)) continue;
    const opened = Date.parse(ticket.openedAt);
    if (Number.isNaN(opened)) continue;
    if (now.getTime() - opened > SEVEN_DAYS_MS) count++;
  }
  return count;
}
