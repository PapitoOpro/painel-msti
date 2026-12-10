# Cadastro da equipe — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tela `/painel/cadastro`, só para o administrador fixo (`painel@`), que inclui, edita e remove pessoas do `data/mailboxes.json`; quem está no arquivo pode entrar.

**Architecture:** o `mailboxes.json` passa a ser a única fonte de "quem entra" (mais os `ADMIN_EMAILS` do `.env`). Um módulo novo `server/src/cadastro/` lê, valida e grava o arquivo (atômico, com `.bak`) e registra as rotas `/api/cadastro`. O login deixa de usar uma lista fixa e passa a consultar uma função `canLogin(email)`, avaliada a cada pedido.

**Tech Stack:** Fastify 5, zod, vitest (server); React 19 + Vite, vitest + Testing Library (web).

**Spec:** `docs/superpowers/specs/2026-12-10-cadastro-equipe-design.md`

## Global Constraints

- Domínio único: todo e-mail cadastrado ou administrador termina em `@mstiautomacao.com.br`.
- `ADMIN_EMAILS` padrão `painel@mstiautomacao.com.br`; substitui `ALLOWED_EMAILS`, que deixa de ser lido.
- A senha da caixa (`pass`) **nunca** sai em resposta HTTP nem em log.
- Gravação atômica: copiar o atual para `mailboxes.json.bak`, gravar `mailboxes.json.tmp`, renomear por cima. Tudo síncrono (`*Sync`) dentro de uma função: o event loop do Node já serializa, sem mutex.
- Logs estruturados com `logger` (`server/src/logger.ts`), mensagem prefixada `cadastro:`.
- Textos da tela em português; sem emoji.
- Checagem de tipos da web: `npx tsc --noEmit` (nunca `tsc -b`, que gera `.js` soltos em `web/src`).

## Review Focus

- Arquivo de cadastro ilegível ou inválido: o administrador ainda entra (admin não depende do arquivo); a tela mostra erro em vez de lista vazia (GET responde 500 `load_failed`). → teste na Task 2 e Task 3.
- Pessoa removida com sessão aberta: o próximo pedido dá 401. → teste na Task 2.
- Editar sem preencher a senha mantém a senha atual; `limparSenha: true` apaga. → teste na Task 1.
- Tentar cadastrar o próprio `painel@` (ou outro administrador) ou e-mail de outro domínio: recusado (409 `admin_reserved` / 400 `invalid_body`). → teste na Task 3.
- E-mail com maiúsculas na URL ou no corpo (`Victor@...`): tratado igual a minúsculas, sem duplicar. → teste na Task 1.

---

### Task 1: Leitura e gravação do cadastro

**Files:**
- Modify: `server/src/collectors/bomcontroleMailboxes.ts` (exportar o schema de uma pessoa como `mailboxSchema`)
- Create: `server/src/cadastro/store.ts`
- Test: `server/test/cadastroStore.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface PessoaView { email: string; name: string; role: 'tecnico' | 'apoio'; suporte: boolean; gestor: boolean; coordenador: boolean; socio: boolean; wootdeskName?: string; temSenha: boolean }
  export interface PessoaInput { name: string; role: 'tecnico' | 'apoio'; suporte: boolean; gestor: boolean; coordenador: boolean; socio: boolean; wootdeskName?: string; pass?: string; limparSenha?: boolean }
  export function listPeople(file: string): PessoaView[]                       // lança se o arquivo não lê/valida
  export function addPerson(file: string, email: string, input: PessoaInput): 'ok' | 'exists'
  export function updatePerson(file: string, email: string, input: PessoaInput): 'ok' | 'not_found'
  export function removePerson(file: string, email: string): 'ok' | 'not_found'
  ```
  Todas normalizam `email` para minúsculas. Erros de leitura/gravação lançam `Error`.

- [ ] **Step 1: Testes que falham** (`cadastroStore.test.ts`, arquivo temporário como em `bomcontroleMailboxes.test.ts`):
  - `list_hides_password_and_flags_it`: arquivo com `pass: 'segredo'` → item com `temSenha: true` e `JSON.stringify(list)` não contém `segredo`.
  - `add_appends_and_rejects_duplicate_case_insensitive`: `addPerson(f, 'Novo@mstiautomacao.com.br', …)` → `'ok'`; de novo com `'novo@…'` → `'exists'`; `loadMailboxes(f)` tem `email: 'novo@mstiautomacao.com.br'`.
  - `update_keeps_password_when_empty`: pessoa com `pass: 'x'`; `updatePerson` com `pass: ''` → `loadMailboxes` ainda `pass: 'x'`; com `pass: 'y'` → `'y'`; com `limparSenha: true` → `''`.
  - `update_changes_flags_and_clears_empty_wootdesk`: `wootdeskName: ''` grava sem o campo.
  - `update_and_remove_unknown_return_not_found`.
  - `write_keeps_backup_of_previous_file`: depois de `removePerson`, `mailboxes.json.bak` tem o conteúdo anterior e não sobra `.tmp`.
- [ ] **Step 2:** `cd server && npx vitest run test/cadastroStore.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `store.ts` usando `loadMailboxes` para ler e `mailboxSchema` para validar o array antes de gravar (`JSON.stringify(list, null, 2) + '\n'`).
- [ ] **Step 4:** mesmo comando → PASS; `npx vitest run` inteiro continua verde.
- [ ] **Step 5:** `git commit -m "feat(cadastro): leitura e gravação do cadastro da equipe"`

### Task 2: Login pelo cadastro e administrador fixo

**Files:**
- Modify: `server/src/config.ts` (trocar `ALLOWED_EMAILS` por `ADMIN_EMAILS`, padrão `painel@mstiautomacao.com.br`, mesma validação de domínio; `config.adminEmails: string[]`)
- Modify: `server/src/auth.ts` (`allowedEmails` → `canLogin(email): boolean` e `isAdmin?(email): boolean`; `/auth/me` ganha `admin`)
- Modify: `server/src/http.ts` (`ServerDeps`: `canLogin`, `isAdmin` no lugar de `allowedEmails`)
- Modify: `server/src/main.ts` (montar `canLogin = admin || está em loadMailboxes(mailboxesFile)`, erro de leitura → só admin)
- Modify: `.env.example`
- Test: `server/test/auth.test.ts`, `server/test/config.test.ts`, `server/test/http.test.ts`, `server/test/conversationRoute.test.ts` (trocar `allowedEmails: [EMAIL]` por `canLogin: (e) => e === EMAIL`)

**Interfaces:**
- Produces: `AuthOptions.canLogin: (email: string) => boolean` (erro conta como "não"); `AuthOptions.isAdmin?: (email: string) => boolean`; `GET /auth/me` → `{ email, admin, suporte, gestor, coordenador, socio }`; `ServerDeps.canLogin`, `ServerDeps.isAdmin`; `config.adminEmails`.

- [ ] **Step 1: Testes que falham**
  - `auth.test.ts` `removed_person_loses_open_session`: `canLogin` lê um `Set` mutável; cria sessão, remove o e-mail do `Set` → `/protected` 401 e `/auth/me` 401.
  - `auth.test.ts` `can_login_error_counts_as_no`: `canLogin` que lança → `/auth/request` 204 sem e-mail enviado.
  - `auth.test.ts` `me_reports_admin`: `isAdmin: (e) => e === EMAIL` → `/auth/me` `admin: true`; sem `isAdmin` → `false`.
  - `config.test.ts`: sem `ADMIN_EMAILS` → `adminEmails` `['painel@mstiautomacao.com.br']`; `'x@gmail.com'` lança `/ADMIN_EMAILS/`; `ALLOWED_EMAILS` não é mais exigido.
- [ ] **Step 2:** `cd server && npx vitest run test/auth.test.ts test/config.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. Em `auth.ts`, `sessionEmail` e `/auth/request`/`/auth/verify` chamam `safely(opts.canLogin, email)` a cada pedido. Em `main.ts`, `isAdmin = (e) => config.adminEmails.includes(e.toLowerCase())`; `canLogin = (e) => isAdmin(e) || loadMailboxes(file).some((m) => m.email === e.toLowerCase())` com `try/catch` → `isAdmin(e)` no erro. `.env.example`: `ADMIN_EMAILS=painel@mstiautomacao.com.br` no lugar de `ALLOWED_EMAILS`.
- [ ] **Step 4:** `cd server && npx vitest run && npx tsc --noEmit -p tsconfig.json` → tudo verde.
- [ ] **Step 5:** `git commit -m "feat(auth): login pelo cadastro e administrador fixo"`

### Task 3: Rotas `/api/cadastro`

**Files:**
- Create: `server/src/cadastro/routes.ts`
- Modify: `server/src/http.ts` (`ServerDeps.cadastroFile?: string`; registrar as rotas quando presente; shell `/painel/cadastro` e `/painel/cadastro/`)
- Modify: `server/src/main.ts` (passar `cadastroFile: mailboxesFile`)
- Test: `server/test/cadastroRoutes.test.ts`

**Interfaces:**
- Consumes: Task 1 (`listPeople`, `addPerson`, `updatePerson`, `removePerson`, `PessoaInput`); Task 2 (`app.sessionEmail`, `app.requireSession`, `isAdmin`).
- Produces: `registerCadastro(app: FastifyInstance, opts: { file: string; isAdmin: (email: string) => boolean }): void` e as rotas:
  - `GET /api/cadastro` → `200 PessoaView[]` | `500 { error: 'load_failed' }`
  - `POST /api/cadastro` corpo `{ email, ...PessoaInput }` → `201` | `400 invalid_body` | `409 exists` | `409 admin_reserved`
  - `PUT /api/cadastro/:email` corpo `PessoaInput` → `204` | `400` | `404 not_found`
  - `DELETE /api/cadastro/:email` → `204` | `404 not_found`
  - Todas: sem sessão `401`; não-admin `403 forbidden`; `cache-control: no-store`; falha de gravação `500 save_failed`.

- [ ] **Step 1: Testes que falham** (`buildServer` com `canLogin`, `isAdmin` e `cadastroFile` temporário; sessão criada pelo fluxo `/auth/request` + `/auth/verify` como em `http.test.ts`):
  - `non_admin_gets_403_on_every_route` (GET, POST, PUT, DELETE).
  - `get_never_returns_password`: corpo não contém o valor de `pass`.
  - `post_rejects_other_domain_and_admin_email`: `x@gmail.com` → 400; `PAINEL@mstiautomacao.com.br` → 409 `admin_reserved`.
  - `post_then_put_then_delete_round_trip`: 201 → PUT muda `gestor: true` (GET reflete) → DELETE 204 → GET sem a pessoa.
  - `put_unknown_email_is_404`; `put_invalid_email_param_is_400`.
  - `broken_file_get_is_500_load_failed`.
- [ ] **Step 2:** `cd server && npx vitest run test/cadastroRoutes.test.ts` → FAIL.
- [ ] **Step 3:** Implementar com zod: `email` `.email().max(254)` + termina em `@mstiautomacao.com.br`; `name` `1..80` (trim); `wootdeskName` `0..80`; `pass` `max(200)`; `role` enum; flags boolean com padrão `false`; `limparSenha` opcional. Parâmetro `:email` passa pelo mesmo schema de e-mail. Log `logger.info({ by, action, target, fields }, 'cadastro: changed')`, onde `fields` são os nomes dos campos alterados (`pass` aparece só como nome, nunca valor). Erro de gravação: `logger.error({ error }, 'cadastro: cannot save')`.
- [ ] **Step 4:** `cd server && npx vitest run && npx tsc --noEmit -p tsconfig.json` → verde.
- [ ] **Step 5:** `git commit -m "feat(cadastro): rotas de administração da equipe"`

### Task 4: Tela "Cadastro"

**Files:**
- Modify: `web/src/route.ts` (`Route` ganha `'cadastro'`; `/painel/cadastro/?`)
- Modify: `web/src/main.tsx` (rota `cadastro: <Cadastro />`)
- Modify: `web/src/components/TechBar.tsx` (`Tool` ganha `'cadastro'`; item `{ id: 'cadastro', label: 'Cadastro', href: '/painel/cadastro', only: 'admin' }`; `Me.admin?: boolean`)
- Modify: `web/src/types.ts` (`PessoaView`, `PessoaInput` iguais aos da Task 1, mais `email` no corpo do POST)
- Create: `web/src/components/Cadastro.tsx`
- Modify: `web/src/theme.css` (classes `cad__*`, só tokens existentes)
- Test: `web/src/components/Cadastro.test.tsx`, `web/src/route.test.ts`, `web/src/components/TechBar.test.tsx`

**Interfaces:**
- Consumes: rotas da Task 3; `useDesempenhoApi` e `LOAD_FAILED` de `Desempenho.tsx` (401 → login, 403 → tela de sem acesso, como nas outras telas); `TechBar` com `current="cadastro"`.
- Produces: `export function Cadastro({ navigate }: Props): JSX.Element`.

Comportamento:
- Tabela: Nome, E-mail, Tipo, Funções (marcadores com o rótulo de cada flag ligada), Senha da caixa ("cadastrada" / "sem senha"), botões Editar e Remover.
- Botão "Incluir pessoa" abre o mesmo formulário vazio; ao editar, o e-mail fica só leitura.
- Textos fixos de ajuda:
  - Nome: "Exatamente como aparece no Bom Controle. Mudar o nome pode separar o histórico de desempenho."
  - Tipo: "Técnico — atende chamados" / "Apoio — só acompanha, não entra na fila".
  - Suporte: "Vê Meu desempenho"; Gestor: "Vê Desempenho da equipe"; Coordenador: "Vê Minhas metas"; Sócio: "Vê Coordenação e marca as entregas".
  - Senha da caixa: "Senha do e-mail da pessoa, para ler os avisos do Bom Controle. Deixe em branco para manter a atual." + caixa "Apagar senha cadastrada" (só ao editar).
- Remover pede `confirm('Remover <nome>? Ela perde o acesso na hora.')`.
- Erro ao salvar: mensagem "Não foi possível salvar. Tente de novo."; 409 `exists`: "Esse e-mail já está cadastrado."; 409 `admin_reserved`: "Esse e-mail é o administrador do painel."

- [ ] **Step 1: Testes que falham**
  - `route.test.ts`: `routeOf('/painel/cadastro')` e `'/painel/cadastro/'` → `'cadastro'`.
  - `TechBar.test.tsx`: `/auth/me` com `admin: true` mostra link "Cadastro"; sem `admin` não mostra.
  - `Cadastro.test.tsx` (fetch simulado):
    - `lists_people_without_password_value`: mostra "Victor", "cadastrada", marcador "Suporte".
    - `add_posts_form_and_reloads`: preencher e salvar → `fetch('/api/cadastro', { method: 'POST', body: … })` com `email` e flags; depois recarrega a lista.
    - `edit_sends_put_without_pass_when_blank`: corpo do PUT sem `pass` (ou `pass: ''`) e URL `/api/cadastro/victor%40mstiautomacao.com.br`.
    - `remove_asks_confirmation`: `confirm` falso → nenhum DELETE; verdadeiro → DELETE.
    - `shows_conflict_message`: resposta 409 `{ error: 'exists' }` → "Esse e-mail já está cadastrado."
- [ ] **Step 2:** `cd web && npx vitest run` → FAIL nos novos.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `cd web && npx vitest run && npx tsc --noEmit` → verde.
- [ ] **Step 5:** `git commit -m "feat(web): tela de cadastro da equipe"`

### Task 5: Publicação e migração na VPS (com aprovação do usuário)

Produção: cada passo abaixo só depois de o usuário aprovar.

- [ ] **Step 1:** Na VPS (`ubuntu@137.131.144.239`): `cp ~/msti/data/painel/mailboxes.json ~/msti/data/painel/mailboxes.json.bak-20261210c`.
- [ ] **Step 2:** Comparar `ALLOWED_EMAILS` de `~/msti/env/painel.env` com os e-mails do `mailboxes.json`; quem estiver só no `.env` (exceto `painel@`) entra no arquivo como `{ email, name, role: 'apoio' }`. Mostrar a lista ao usuário antes de gravar.
- [ ] **Step 3:** No `painel.env`: remover `ALLOWED_EMAILS`, incluir `ADMIN_EMAILS=painel@mstiautomacao.com.br`.
- [ ] **Step 4:** Push de `main` do painel-msti e `cd ~/msti/msti-vps && ./deploy.sh`.
- [ ] **Step 5:** Verificar: login com `painel@` mostra "Cadastro"; login de um técnico não mostra e `GET /api/cadastro` dá 403; `docker compose logs painel` sem erro.
- [ ] **Step 6:** Atualizar o README do `msti-vps` (seção dos perfis do painel): cadastro agora pela tela; `ADMIN_EMAILS` no `.env`.
