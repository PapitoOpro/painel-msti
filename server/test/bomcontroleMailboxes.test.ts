import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isCoordinator, isManager, isPartner, loadMailboxes, supportPerson } from '../src/collectors/bomcontroleMailboxes.js';

function file(content: unknown): string {
  const p = join(mkdtempSync(join(tmpdir(), 'mbx-')), 'mailboxes.json');
  writeFileSync(p, JSON.stringify(content));
  return p;
}

describe('mailboxes', () => {
  it('mailboxes_default_suporte_false', () => {
    const [m] = loadMailboxes(file([{ email: 'rafael@mstiautomacao.com.br', name: 'Rafael' }]));
    expect(m!.suporte).toBe(false);
    expect(m!.wootdeskName).toBeUndefined();
  });

  it('support_person_matches_case_insensitive_and_requires_flag', () => {
    const list = loadMailboxes(
      file([
        { email: 'Gabriela@mstiautomacao.com.br', name: 'Gabriela Rocha', suporte: true, wootdeskName: 'Gabriela' },
        { email: 'rafael@mstiautomacao.com.br', name: 'Rafael' },
      ]),
    );
    expect(supportPerson(list, 'GABRIELA@mstiautomacao.com.br')).toMatchObject({ name: 'Gabriela Rocha', wootdeskName: 'Gabriela' });
    expect(supportPerson(list, 'rafael@mstiautomacao.com.br')).toBeNull();
    expect(supportPerson(list, 'ninguem@mstiautomacao.com.br')).toBeNull();
  });

  it('manager_flag_defaults_false_and_is_matched_case_insensitive', () => {
    const list = loadMailboxes(
      file([
        { email: 'kaue@mstiautomacao.com.br', name: 'Kauê', role: 'apoio', gestor: true },
        { email: 'victor@mstiautomacao.com.br', name: 'Victor', suporte: true },
      ]),
    );
    expect(list[1]!.gestor).toBe(false);
    expect(isManager(list, 'KAUE@mstiautomacao.com.br')).toBe(true);
    expect(isManager(list, 'victor@mstiautomacao.com.br')).toBe(false);
    expect(isManager(list, 'ninguem@mstiautomacao.com.br')).toBe(false);
  });

  it('coordinator_and_partner_flags_default_false', () => {
    const list = loadMailboxes(file([{ email: 'victor@mstiautomacao.com.br', name: 'Victor' }]));
    expect(list[0]!.coordenador).toBe(false);
    expect(list[0]!.socio).toBe(false);
  });

  it('is_coordinator_and_partner_match_case_insensitive', () => {
    const list = loadMailboxes(
      file([
        { email: 'rafael@x.com', name: 'Rafael', coordenador: true },
        { email: 'socio@x.com', name: 'Sócio', socio: true },
        { email: 'victor@x.com', name: 'Victor' },
      ]),
    );
    expect(isCoordinator(list, 'Rafael@X.com')).toBe(true);
    expect(isCoordinator(list, 'socio@x.com')).toBe(false);
    expect(isPartner(list, 'SOCIO@x.com')).toBe(true);
    expect(isPartner(list, 'rafael@x.com')).toBe(false);
    expect(isPartner(list, 'ninguem@x.com')).toBe(false);
  });
});
