import { describe, expect, it } from 'vitest';
import { makeLoginRules } from '../src/cadastro/login.js';
import type { Mailbox } from '../src/collectors/bomcontroleMailboxes.js';

const victor: Mailbox = { email: 'victor@mstiautomacao.com.br', pass: '', name: 'Victor', role: 'tecnico', suporte: true, gestor: false, coordenador: false, socio: false };

describe('login rules', () => {
  it('admin_logs_in_even_with_a_broken_file', () => {
    const errors: unknown[] = [];
    const rules = makeLoginRules(['painel@mstiautomacao.com.br'], () => {
      throw new Error('invalid mailboxes file');
    }, (err) => errors.push(err));
    expect(rules.isAdmin('PAINEL@mstiautomacao.com.br')).toBe(true);
    expect(rules.canLogin('Painel@mstiautomacao.com.br')).toBe(true);
    expect(rules.canLogin('victor@mstiautomacao.com.br')).toBe(false);
    expect(errors).toHaveLength(1);
  });

  it('listed_person_logs_in_case_insensitive_and_unlisted_does_not', () => {
    const rules = makeLoginRules(['painel@mstiautomacao.com.br'], () => [victor]);
    expect(rules.canLogin('VICTOR@mstiautomacao.com.br')).toBe(true);
    expect(rules.isAdmin('victor@mstiautomacao.com.br')).toBe(false);
    expect(rules.canLogin('ninguem@mstiautomacao.com.br')).toBe(false);
  });
});
