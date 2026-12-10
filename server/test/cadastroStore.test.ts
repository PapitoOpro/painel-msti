import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addPerson, listPeople, removePerson, updatePerson, type PessoaInput } from '../src/cadastro/store.js';
import { loadMailboxes } from '../src/collectors/bomcontroleMailboxes.js';

function file(content: unknown): string {
  const p = join(mkdtempSync(join(tmpdir(), 'cad-')), 'mailboxes.json');
  writeFileSync(p, JSON.stringify(content));
  return p;
}

const input = (o: Partial<PessoaInput> = {}): PessoaInput => ({
  name: 'Novo',
  role: 'tecnico',
  suporte: false,
  gestor: false,
  coordenador: false,
  socio: false,
  ...o,
});

const VICTOR = { email: 'victor@mstiautomacao.com.br', pass: 'x', name: 'Victor', suporte: true };

describe('cadastro store', () => {
  it('list_hides_password_and_flags_it', () => {
    const f = file([{ ...VICTOR, pass: 'segredo' }, { email: 'kaue@mstiautomacao.com.br', name: 'Kauê', role: 'apoio' }]);
    const list = listPeople(f);
    expect(list[0]).toMatchObject({ email: 'victor@mstiautomacao.com.br', name: 'Victor', suporte: true, temSenha: true });
    expect(list[1]).toMatchObject({ temSenha: false, role: 'apoio' });
    expect(JSON.stringify(list)).not.toContain('segredo');
  });

  it('add_appends_and_rejects_duplicate_case_insensitive', () => {
    const f = file([VICTOR]);
    expect(addPerson(f, 'Novo@mstiautomacao.com.br', input({ pass: 'p', gestor: true }))).toBe('ok');
    expect(addPerson(f, 'novo@mstiautomacao.com.br', input())).toBe('exists');
    const all = loadMailboxes(f);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ email: 'novo@mstiautomacao.com.br', pass: 'p', gestor: true });
  });

  it('update_keeps_password_when_empty', () => {
    const f = file([VICTOR]);
    expect(updatePerson(f, 'VICTOR@mstiautomacao.com.br', input({ name: 'Victor', pass: '' }))).toBe('ok');
    expect(loadMailboxes(f)[0]!.pass).toBe('x');
    updatePerson(f, 'victor@mstiautomacao.com.br', input({ name: 'Victor' }));
    expect(loadMailboxes(f)[0]!.pass).toBe('x');
    updatePerson(f, 'victor@mstiautomacao.com.br', input({ name: 'Victor', pass: 'y' }));
    expect(loadMailboxes(f)[0]!.pass).toBe('y');
    updatePerson(f, 'victor@mstiautomacao.com.br', input({ name: 'Victor', limparSenha: true }));
    expect(loadMailboxes(f)[0]!.pass).toBe('');
  });

  it('update_changes_flags_and_clears_empty_wootdesk', () => {
    const f = file([{ ...VICTOR, wootdeskName: 'Vitão' }]);
    updatePerson(f, 'victor@mstiautomacao.com.br', input({ name: 'Victor S', socio: true, wootdeskName: '' }));
    const [m] = loadMailboxes(f);
    expect(m).toMatchObject({ name: 'Victor S', socio: true, suporte: false });
    expect(m!.wootdeskName).toBeUndefined();
    expect(readFileSync(f, 'utf8')).not.toContain('wootdeskName');
  });

  it('update_and_remove_unknown_return_not_found', () => {
    const f = file([VICTOR]);
    expect(updatePerson(f, 'ninguem@mstiautomacao.com.br', input())).toBe('not_found');
    expect(removePerson(f, 'ninguem@mstiautomacao.com.br')).toBe('not_found');
    expect(loadMailboxes(f)).toHaveLength(1);
  });

  it('write_keeps_backup_of_previous_file', () => {
    const f = file([VICTOR]);
    const before = readFileSync(f, 'utf8');
    expect(removePerson(f, 'Victor@mstiautomacao.com.br')).toBe('ok');
    expect(loadMailboxes(f)).toHaveLength(0);
    expect(readFileSync(`${f}.bak`, 'utf8')).toBe(before);
    expect(existsSync(`${f}.tmp`)).toBe(false);
  });
});
