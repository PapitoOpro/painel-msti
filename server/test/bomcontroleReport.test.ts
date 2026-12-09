import { describe, expect, it } from 'vitest';
import { firstAccepted, isAgentReport } from '../src/collectors/bomcontroleReport.js';

const agent = { receivedAt: new Date('2026-12-09T03:01:00Z'), csv: 'Tickets por agente - ServiceDesk BomControle;;;\nAgente;;Victor' };
const prazo = { receivedAt: new Date('2026-12-09T10:00:00Z'), csv: '﻿CodigoTicket;TituloTicket;DescricaoTicket' };

async function* list(items: typeof agent[]) {
  for (const i of items) yield i;
}

describe('bomcontroleReport', () => {
  it('first_accepted_skips_newer_csv_of_another_format', async () => {
    expect(await firstAccepted(list([prazo, agent]), isAgentReport)).toBe(agent);
  });

  it('first_accepted_returns_null_when_none_match', async () => {
    expect(await firstAccepted(list([prazo]), isAgentReport)).toBeNull();
  });

  it('is_agent_report_rejects_bom_and_other_headers', () => {
    expect(isAgentReport(agent.csv)).toBe(true);
    expect(isAgentReport(prazo.csv)).toBe(false);
    expect(isAgentReport('﻿Tickets por agente')).toBe(false);
    expect(isAgentReport('')).toBe(false);
  });
});
