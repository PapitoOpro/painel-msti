import { copyFileSync, existsSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { loadMailboxes, mailboxSchema, type Mailbox } from '../collectors/bomcontroleMailboxes.js';

/** One person as the admin screen sees it: never the mailbox password, only whether there is one. */
export interface PessoaView {
  email: string;
  name: string;
  role: 'tecnico' | 'apoio';
  suporte: boolean;
  gestor: boolean;
  coordenador: boolean;
  socio: boolean;
  wootdeskName?: string;
  temSenha: boolean;
}

/** What the admin screen sends. Empty/absent pass keeps the current one; limparSenha erases it. */
export interface PessoaInput {
  name: string;
  role: 'tecnico' | 'apoio';
  suporte: boolean;
  gestor: boolean;
  coordenador: boolean;
  socio: boolean;
  wootdeskName?: string;
  pass?: string;
  limparSenha?: boolean;
}

const toView = (m: Mailbox): PessoaView => ({
  email: m.email,
  name: m.name,
  role: m.role,
  suporte: m.suporte,
  gestor: m.gestor,
  coordenador: m.coordenador,
  socio: m.socio,
  ...(m.wootdeskName ? { wootdeskName: m.wootdeskName } : {}),
  temSenha: m.pass !== '',
});

function toMailbox(email: string, input: PessoaInput, currentPass: string): Mailbox {
  const wootdesk = input.wootdeskName?.trim();
  const pass = input.limparSenha ? '' : input.pass ? input.pass : currentPass;
  return {
    email,
    pass,
    name: input.name.trim(),
    role: input.role,
    suporte: input.suporte,
    gestor: input.gestor,
    coordenador: input.coordenador,
    socio: input.socio,
    ...(wootdesk ? { wootdeskName: wootdesk } : {}),
  };
}

/**
 * Validates, keeps the previous file as .bak and replaces it atomically (tmp + rename).
 * All synchronous: the event loop already serializes concurrent requests.
 */
function save(file: string, list: Mailbox[]): void {
  const valid = z.array(mailboxSchema).parse(list);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(valid, null, 2)}\n`, { mode: 0o600 });
  if (existsSync(file)) copyFileSync(file, `${file}.bak`);
  renameSync(tmp, file);
}

export function listPeople(file: string): PessoaView[] {
  return loadMailboxes(file).map(toView);
}

export function addPerson(file: string, email: string, input: PessoaInput): 'ok' | 'exists' {
  const e = email.toLowerCase();
  const list = loadMailboxes(file);
  if (list.some((m) => m.email === e)) return 'exists';
  save(file, [...list, toMailbox(e, input, '')]);
  return 'ok';
}

export function updatePerson(file: string, email: string, input: PessoaInput): 'ok' | 'not_found' {
  const e = email.toLowerCase();
  const list = loadMailboxes(file);
  const i = list.findIndex((m) => m.email === e);
  if (i < 0) return 'not_found';
  save(file, list.map((m, j) => (j === i ? toMailbox(e, input, m.pass) : m)));
  return 'ok';
}

export function removePerson(file: string, email: string): 'ok' | 'not_found' {
  const e = email.toLowerCase();
  const list = loadMailboxes(file);
  if (!list.some((m) => m.email === e)) return 'not_found';
  save(file, list.filter((m) => m.email !== e));
  return 'ok';
}
