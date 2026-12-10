import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const full: NodeJS.ProcessEnv = {
  PORT: '8080',
  WOOTDESK_URL: 'https://app.wootdesk.com.br',
  WOOTDESK_ACCOUNT_ID: '3',
  WOOTDESK_TOKEN: 't1',
  THREECX_URL: 'https://msti.my3cx.com.br:5001',
  THREECX_CLIENT_ID: 'painel',
  THREECX_CLIENT_SECRET: 's1',
  SESSION_SECRET: 'x'.repeat(32),
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'u',
  SMTP_PASS: 'p',
  SMTP_FROM: 'painel@mstiautomacao.com.br',
};

describe('loadConfig', () => {
  it('returns parsed config with defaults and normalized emails', () => {
    const cfg = loadConfig(full);
    expect(cfg.port).toBe(8080);
    expect(cfg.pollIntervalMs).toBe(30000);
    expect(cfg.adminEmails).toEqual(['painel@mstiautomacao.com.br']);
  });

  it('throws naming the missing variable', () => {
    const { WOOTDESK_TOKEN: _omit, ...rest } = full;
    expect(() => loadConfig(rest)).toThrow(/WOOTDESK_TOKEN/);
  });

  it('desempenho_defaults_and_parsing', () => {
    expect(loadConfig(full).desempenho).toEqual({
      projectTypes: ['Instalação', 'Atualização', 'Reinstalação', 'Treinamento', 'Acompanhamento inicial', 'Reativação', 'Troca de CNPJ'],
      refreshMs: 600000,
    });
    const cfg = loadConfig({ ...full, DESEMPENHO_PROJECT_TYPES: 'Instalação, Projeto', DESEMPENHO_REFRESH_MS: '300000' });
    expect(cfg.desempenho).toEqual({ projectTypes: ['Instalação', 'Projeto'], refreshMs: 300000 });
  });

  it('sla_defaults_and_parsing', () => {
    const def = loadConfig(full);
    expect(def.sla).toEqual({ limitMin: 15, holidays: [] });
    expect(def.ignoreAgents).toEqual(['Agente TV']);
    const cfg = loadConfig({ ...full, SLA_LIMIT_MIN: '7', HOLIDAYS: '2026-12-25, 2027-01-01', IGNORE_AGENTS: 'Agente TV,Robo' });
    expect(cfg.sla).toEqual({ limitMin: 7, holidays: ['2026-12-25', '2027-01-01'] });
    expect(cfg.ignoreAgents).toEqual(['Agente TV', 'Robo']);
  });

  it('threecx_counted_queues_default_to_the_day_queue_and_can_be_listed', () => {
    expect(loadConfig(full).threecx.countedQueues).toEqual(['8000']);
    expect(loadConfig({ ...full, THREECX_COUNTED_QUEUES: '8000, 8003' }).threecx.countedQueues).toEqual(['8000', '8003']);
  });

  it('threecx_long_call_threshold_defaults_to_15_minutes', () => {
    expect(loadConfig(full).threecx.longCallMin).toBe(15);
    expect(loadConfig({ ...full, THREECX_LONG_CALL_MIN: '20' }).threecx.longCallMin).toBe(20);
  });

  it('threecx_ignored_agents_default_to_the_telepol_maintenance_extension', () => {
    expect(loadConfig(full).threecx.ignoreAgents).toEqual(['Telepol Manutenção']);
    expect(loadConfig({ ...full, THREECX_IGNORE_AGENTS: 'Telepol Manutenção, Teste' }).threecx.ignoreAgents).toEqual(['Telepol Manutenção', 'Teste']);
  });

  it('rejects_malformed_holiday_dates', () => {
    expect(() => loadConfig({ ...full, HOLIDAYS: '25/12/2026' })).toThrow(/HOLIDAYS/);
  });

  it('rejects admin emails outside the company domain', () => {
    expect(() => loadConfig({ ...full, ADMIN_EMAILS: 'x@gmail.com' })).toThrow(/ADMIN_EMAILS/);
  });

  it('admin_emails_are_normalized_and_allowed_emails_is_ignored', () => {
    const cfg = loadConfig({ ...full, ADMIN_EMAILS: 'Painel@mstiautomacao.com.br, b@mstiautomacao.com.br', ALLOWED_EMAILS: 'x@gmail.com' });
    expect(cfg.adminEmails).toEqual(['painel@mstiautomacao.com.br', 'b@mstiautomacao.com.br']);
  });

  it('imap_defaults_to_the_smtp_mailbox_and_can_be_overridden', () => {
    expect(loadConfig(full).imap).toEqual({ host: 'smtp.example.com', port: 993 });
    expect(loadConfig({ ...full, IMAP_HOST: 'imap.example.com', IMAP_PORT: '143' }).imap).toMatchObject({ host: 'imap.example.com', port: 143 });
  });
});
