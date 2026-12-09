# Metas da coordenação — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tela "Minhas metas" do coordenador (Rafael), com a estimativa da fatia da equipe e as 4 entregas marcadas pelos sócios (Rodrigo e Kauê), e a estimativa do variável de cada técnico na tela da equipe.

**Architecture:** três módulos novos em `server/src/desempenho/`:
- `variavel.ts`: estimativa por técnico a partir da `DesempenhoView` que já existe;
- `backlog.ts`: contagem dos chamados antigos a partir do quadro;
- `coordStore.ts`: arquivo `coordenacao.json` com a média da equipe, o backlog e as entregas, por mês.

O `service.ts` grava a média a cada refresh e o backlog a cada leitura do quadro, e expõe `coordView` e `markDelivery`. O HTTP ganha GET e PUT; a web ganha a coluna na tela da equipe e a tela nova.

**Tech Stack:** TypeScript, Node, Fastify 5, zod, vitest; web em React 19 + Vite + @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-12-09-metas-coordenador-design.md` (e, para as metas do suporte, `2026-12-09-meu-desempenho-design.md`).

## Global Constraints

- Nenhum R$ em tela, resposta de API ou log. Tudo em %, com uma casa decimal no servidor e arredondado na tela.
- Pesos: Chamados 35, Satisfação 30, Atendimento 25, Qualidade 10. Pagamento por situação: `atingida` 100, `quase` 75, `atencao` 50, `abaixo` 0.
- Coordenador: 50 × média da equipe ÷ 100 + 12,5 por entrega `cumprida`. Pendentes: "+ até 12,5 × pendentes".
- Entregas (ids e rótulos): `relatorio` "Relatório mensal", `treinamentos` "Treinamentos da equipe", `implantacao` "Prazo de implantação", `backlog` "Backlog reduzido". Status: `cumprida` | `nao_cumprida` | `pendente` (padrão).
- Quem vê `/api/desempenho/coordenacao`: `coordenador: true` ou `socio: true`. Quem marca: só `socio: true`. Demais: 403.
- Meses permitidos: mês atual e anterior (fuso São Paulo, `spMonth`). Outro mês: GET usa o atual; PUT responde 400.
- Observação: até 200 caracteres, sem quebra de linha. Nunca vai para o log.
- Backlog: chamado fora de `closedStages` com `openedAt` há **mais de 7 dias corridos** (7 × 24 h), excluindo ids que o CSV de prazo (mês ou carry-over) marca como projeto (`isProject`). Janeiro mostra "mês de ajuste".
- A tela de cada técnico (`/api/desempenho`) **não muda**: nenhuma estimativa nela.
- Textos fixos: "Minhas metas" (botão do coordenador), "Coordenação" (botão dos sócios), "Metas da coordenação", "Estimativa, não é o cálculo oficial. As entregas são conferidas pelos sócios.", "aguardando avaliação do gestor", "mês de ajuste".

## Review Focus

1. Coordenador que também é gestor tentando marcar a própria entrega por PUT direto: tem que dar 403.
2. Virada do mês: no dia 1º, a tela do mês anterior tem que mostrar a média gravada no fim do mês, não zero nem a do mês novo.
3. Wootdesk fora do ar: estimativa "sem dados agora" (null), e a média da equipe ignora quem não tem estimativa; se ninguém tiver, a média é null e a estimativa do coordenador também.
4. `coordenacao.json` corrompido ou ausente: leitura volta ao vazio, com log de aviso, sem derrubar o painel.
5. Observação com HTML ou texto longo: rejeitada acima de 200 caracteres; na tela, renderizada como texto.

---

### Task 1: Papéis `coordenador` e `socio`

**Files:**
- Modify: `server/src/collectors/bomcontroleMailboxes.ts`, `server/src/auth.ts`
- Test: `server/test/bomcontroleMailboxes.test.ts`, `server/test/auth.test.ts`

**Interfaces:**
- Produces: schema com `coordenador: z.boolean().default(false)` e `socio: z.boolean().default(false)`; `isCoordinator(mailboxes: Mailbox[], email: string): boolean`; `isPartner(mailboxes: Mailbox[], email: string): boolean` (e-mail sem diferença de maiúsculas, como `isManager`); `AuthOptions.isCoordinator?` e `AuthOptions.isPartner?`; `/auth/me` → `{ email, suporte, gestor, coordenador, socio }`.

- [ ] **Step 1: testes que falham**
  - `coordinator_and_partner_flags_default_false`: linha sem os campos → os dois `false`.
  - `is_coordinator_and_partner_match_case_insensitive`: `isCoordinator(mb, 'Rafael@X')` true; `isPartner` true só para quem tem `socio`.
  - `me_reports_coordinator_and_partner`: `/auth/me` com `isCoordinator: () => true`, `isPartner: () => false` → `coordenador: true, socio: false`; check que lança → `false` (mesmo `safely`).
- [ ] **Step 2:** `cd server && npx vitest run test/bomcontroleMailboxes.test.ts test/auth.test.ts` → FAIL (funções inexistentes / campos ausentes).
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** commit `feat(coordenacao): papéis coordenador e sócio`.

### Task 2: Estimativa do variável por técnico

**Files:**
- Create: `server/src/desempenho/variavel.ts`
- Test: `server/test/variavel.test.ts`

**Interfaces:**
- Consumes: `DesempenhoView`, `MetricView`, `Situation`.
- Produces:
  ```ts
  type PillarId = 'chamados' | 'satisfacao' | 'atendimento' | 'qualidade';
  interface PillarView { id: PillarId; weight: number; paid: number; fewCases: boolean; pending: boolean; locked: boolean }
  interface VariableEstimate { percent: number; pillars: PillarView[] }
  function estimateVariable(view: DesempenhoView): VariableEstimate | null;
  function teamAverage(estimates: (VariableEstimate | null)[]): number | null;
  ```
  Pilares: chamados ← `prazo`, `reabertura`; satisfacao ← `satisfacao`, `respondidas`; atendimento ← `primeiraResposta`; qualidade ← nenhuma (sempre `paid: 100, pending: true`). Medida usável = `available && !fewCases && situation !== null`. Pilar sem medida usável → `paid: 100, fewCases: true`. Senão `paid` = menor pagamento entre as usáveis. Atendimento com `view.lockWarning` → `paid: 0, locked: true`. Qualquer medida `!available` → `null`. `percent` = Σ weight × paid ÷ 100, uma casa. `teamAverage` = média simples das não nulas, uma casa; todas nulas → `null`.

- [ ] **Step 1: testes que falham**
  - `all_met_is_100`: todas `atingida` → `percent` 100.
  - `pillar_pays_the_worse_of_its_two_metrics`: prazo `atingida`, reabertura `atencao` → chamados `paid` 50; percent = 35×0,5 + 30 + 25 + 10 = 82,5.
  - `few_cases_metric_is_ignored_inside_pillar`: satisfacao `fewCases`, respondidas `abaixo` → satisfacao `paid` 0.
  - `pillar_without_enough_cases_counts_full`: prazo e reabertura `fewCases` → chamados `paid` 100, `fewCases` true.
  - `quality_lock_zeroes_atendimento`: `lockWarning: true`, primeiraResposta `atingida` → atendimento `paid` 0, `locked` true; percent 75.
  - `unavailable_source_gives_null`: respondidas `available: false` → `null`.
  - `quality_counts_full_and_pending`: pilar qualidade `paid` 100, `pending` true.
  - `team_average_skips_null`: `[90, null, 70]` → 80; `[null]` → `null`.
- [ ] **Step 2:** `cd server && npx vitest run test/variavel.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** commit `feat(coordenacao): estimativa do variável por técnico`.

### Task 3: Contagem do backlog

**Files:**
- Create: `server/src/desempenho/backlog.ts`
- Test: `server/test/backlog.test.ts`

**Interfaces:**
- Consumes: `WebTicket` (`id`, `stage`, `openedAt`).
- Produces: `countBacklog(tickets: WebTicket[], projectIds: Set<number>, closedStages: string[], now: Date): number`. Estágio comparado sem diferença de maiúsculas. `openedAt` inválido → não conta.

- [ ] **Step 1: testes que falham**
  - `counts_open_tickets_older_than_7_days`: aberto há 8 dias conta; há 6 dias não; exatamente 7 × 24 h não conta.
  - `closed_stages_do_not_count`: `Feito`/`fechado` fora.
  - `known_projects_do_not_count`: id em `projectIds` fora.
  - `invalid_date_is_ignored`.
- [ ] **Step 2:** `cd server && npx vitest run test/backlog.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** commit `feat(coordenacao): contagem do backlog`.

### Task 4: Arquivo da coordenação

**Files:**
- Create: `server/src/desempenho/coordStore.ts`
- Test: `server/test/coordStore.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type DeliveryId = 'relatorio' | 'treinamentos' | 'implantacao' | 'backlog';
  type DeliveryStatus = 'cumprida' | 'nao_cumprida' | 'pendente';
  interface Delivery { status: DeliveryStatus; obs: string; by: string | null; at: string | null }
  interface CoordMonth {
    equipe: { media: number | null; pessoas: Record<string, number | null>; at: string } | null;
    backlog: { count: number; at: string } | null;
    entregas: Record<DeliveryId, Delivery>;
  }
  class CoordStore {
    constructor(file: string);
    recordTeam(month: string, media: number | null, pessoas: Record<string, number | null>, at: Date): void;
    recordBacklog(month: string, count: number, at: Date): void;
    mark(month: string, id: DeliveryId, status: DeliveryStatus, obs: string, by: string, at: Date): void;
    month(month: string): CoordMonth; // entregas ausentes → { status: 'pendente', obs: '', by: null, at: null }
  }
  const DELIVERY_IDS: DeliveryId[];
  ```
  Mesmo padrão de `PrazoStore`: lê no construtor (ausente → vazio; JSON inválido → vazio + `logger.warn`), grava tmp + rename. `recordTeam` e `recordBacklog` só gravam no disco quando o valor muda (media/pessoas/count); o `at` em memória sempre atualiza.

- [ ] **Step 1: testes que falham**
  - `empty_month_has_pending_deliveries`.
  - `mark_persists_across_instances`: marca, cria outro `CoordStore` no mesmo arquivo, lê igual (status, obs, by, at).
  - `record_team_and_backlog_keep_last_value_per_month`: duas gravações no mesmo mês → vale a última; outro mês fica separado.
  - `unchanged_values_do_not_rewrite_file`: `mtime` igual após `recordBacklog` com o mesmo `count`.
  - `corrupt_file_starts_empty`: arquivo `"{"` → `month()` vazio, sem exceção.
- [ ] **Step 2:** `cd server && npx vitest run test/coordStore.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** commit `feat(coordenacao): arquivo da coordenação`.

### Task 5: Serviço — estimativas na equipe, gravação, `coordView` e `markDelivery`

**Files:**
- Modify: `server/src/desempenho/service.ts`
- Test: `server/test/desempenhoService.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  ```ts
  // DesempenhoDeps ganha: coord: CoordStore
  // TeamView ganha: variavel: Record<string, VariableEstimate | null> (por nome); mediaVariavel: number | null
  interface DeliveryView { id: DeliveryId; status: DeliveryStatus; obs: string; by: string | null /* nome do sócio */; at: string | null }
  interface CoordView {
    month: string; months: string[]; // [atual, anterior]
    equipe: { media: number | null; at: string | null };
    entregas: DeliveryView[]; // na ordem de DELIVERY_IDS
    backlog: { count: number | null; at: string | null; previous: number | null; ajuste: boolean };
    estimativa: number | null; pendente: number; canMark: boolean;
  }
  // DesempenhoService ganha:
  coordView(email: string, month?: string): CoordView | null;
  markDelivery(email: string, input: { month: string; id: DeliveryId; status: DeliveryStatus; obs: string }): 'ok' | 'forbidden' | 'invalid';
  ```
  - `teamView` calcula `estimateVariable` de cada pessoa e `teamAverage`.
  - `refresh()`, depois do CSV e do Wootdesk, grava `coord.recordTeam(mês atual, média, por pessoa)` (try/catch + `warn`).
  - `onBoard` grava `coord.recordBacklog(mês atual, countBacklog(...))` **antes** do retorno antecipado de "nenhum id bate"; `projectIds` = ids de `prazo.get(now)` (tickets + carryOver) com `isProject`.
  - `coordView`: null se nem coordenador nem sócio. Mês fora de [atual, anterior] → atual. Mês atual: `equipe.media` calculada ao vivo; anterior: a gravada. `backlog.previous` = `count` do mês anterior ao exibido; `ajuste` = mês exibido termina em `-01`. `estimativa` = media null → null; senão 0,5 × media + 12,5 × cumpridas, uma casa. `pendente` = 12,5 × pendentes. `canMark` = `isPartner`. `by` vira o nome do cadastro (e-mail desconhecido → o próprio e-mail).
  - `markDelivery`: não-sócio → `'forbidden'` (vale também para quem é coordenador e gestor); mês fora de [atual, anterior], id/status desconhecido, obs > 200 ou com `\n` → `'invalid'`; senão grava (obs com `trim`), `logger.info({ by, month, id, status })` e `'ok'`.

- [ ] **Step 1: testes que falham**
  - `team_view_has_estimates_and_average`.
  - `technician_view_has_no_estimate`: `viewFor` não tem `variavel`.
  - `refresh_records_team_average_for_the_month`.
  - `board_records_backlog_even_without_matching_ids`.
  - `coord_view_forbidden_for_others`: técnico e gestor sem papel → null.
  - `coord_view_previous_month_uses_recorded_average`: grava média de novembro; `now` em 01/12 → `coordView(.., '2026-11').equipe.media` = gravada.
  - `estimate_counts_only_fulfilled_deliveries`: media 80, 2 cumpridas, 1 pendente → estimativa 65, pendente 12,5.
  - `coordinator_cannot_mark`: coordenador+gestor → `'forbidden'`.
  - `partner_marks_and_name_is_shown`: sócio marca → `'ok'`; `coordView` mostra `by` = nome do sócio.
  - `invalid_marks_are_rejected`: mês de 2 meses atrás, obs de 201 caracteres, status `'x'` → `'invalid'`.
  - `january_backlog_is_adjustment`.
- [ ] **Step 2:** `cd server && npx vitest run test/desempenhoService.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `cd server && npx vitest run` → todos PASS.
- [ ] **Step 5:** commit `feat(coordenacao): serviço da coordenação`.

### Task 6: HTTP e `main.ts`

**Files:**
- Modify: `server/src/http.ts`, `server/src/main.ts`
- Test: `server/test/http.test.ts`

**Interfaces:**
- Consumes: Task 5.
- Produces:
  - `GET /api/desempenho/coordenacao?mes=AAAA-MM` (sessão; `no-store`; null → 403).
  - `PUT /api/desempenho/coordenacao/entregas`, corpo zod `{ mes: /^\d{4}-\d{2}$/, entrega: enum, status: enum, obs: string max 200 default '' }`; corpo inválido → 400; `'forbidden'` → 403; `'invalid'` → 400; `'ok'` → 204. O e-mail vem só da sessão. Cookie da sessão já é `SameSite=Lax`.
  - Shell do SPA: `/painel/coordenacao` e `/painel/coordenacao/`.
  - `main.ts`: `coord: new CoordStore(join(config.dataDir, 'coordenacao.json'))`; `isCoordinator` e `isPartner` para `buildServer`; `ServerDeps.desempenho` ganha `coordView` e `markDelivery`.

- [ ] **Step 1: testes que falham**
  - `coordenacao_requires_session` (401), `coordenacao_403_when_not_allowed`, `coordenacao_passes_month_query`.
  - `put_entregas_uses_session_email_and_returns_204`, `put_entregas_403_when_forbidden`, `put_entregas_400_on_bad_body`.
  - `coordenacao_shell_route_serves_index`.
- [ ] **Step 2:** `cd server && npx vitest run test/http.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `cd server && npx vitest run && npx tsc --noEmit -p .` → PASS, sem erros.
- [ ] **Step 5:** commit `feat(coordenacao): rotas e montagem`.

### Task 7: Web — coluna na equipe, botão e tela "Metas da coordenação"

**Files:**
- Modify: `web/src/types.ts`, `web/src/route.ts`, `web/src/main.tsx`, `web/src/components/TechBar.tsx`, `web/src/components/Equipe.tsx`, `web/src/theme.css`
- Create: `web/src/components/Coordenacao.tsx`
- Test: `web/src/route.test.ts`, `web/src/components/TechBar.test.tsx`, `web/src/components/Equipe.test.tsx`, `web/src/components/Coordenacao.test.tsx`

**Interfaces:**
- Consumes: JSON das Tasks 5–6; `useDesempenhoApi`, `monthName`, `LOAD_FAILED` de `Desempenho.tsx`.
- Produces: `Route` com `'coordenacao'`; `Coordenacao({ navigate? })`; tool na TechBar com id `'coordenacao'`, href `/painel/coordenacao`, rótulo "Minhas metas" quando `me.coordenador`, "Coordenação" quando só `me.socio`, oculta para os demais.

  Equipe: coluna "Variável (estim.)" com `percent%` ou "—"; na linha Equipe, `mediaVariavel`. No detalhe da pessoa, abaixo do `PerfCard`, a lista de pilares: "Chamados (35%) paga 50%", com "poucos casos", "trava de qualidade" ou "aguardando avaliação do gestor" quando for o caso.

  Coordenacao: título "Metas da coordenação · <mês>"; botão para o outro mês de `months`; cabeçalho "estimativa: N% do variável" (ou "sem dados agora") e "+ até P% em entregas pendentes" quando P > 0; linha "Fatia da equipe (50%) · média do time N%"; uma linha por entrega com status, "· <nome>, dd/mm" e observação (texto, nunca HTML); na linha do backlog, "N antigos agora (eram M no fim de <mês>)" ou "sem dado do mês anterior", e "mês de ajuste" se `ajuste`. Com `canMark`: três botões por entrega (`aria-pressed` no status atual), campo de observação (`maxLength` 200) e "Salvar". O PUT envia `{ mes, entrega, status, obs }` e recarrega a visão; erro → mensagem "Não foi possível salvar. Tente de novo." Rodapé com o texto fixo da estimativa. 401 → `/?next=/painel/coordenacao`; 403 → `/painel`.

- [ ] **Step 1: testes que falham**
  - route: `/painel/coordenacao` e com barra → `'coordenacao'`.
  - TechBar: `coordinator_sees_minhas_metas`, `partner_sees_coordenacao`, `technician_sees_neither`.
  - Equipe: `shows_variable_estimate_column_and_team_average`; `detail_lists_pillars_with_quality_pending`.
  - Coordenacao: `shows_estimate_pending_and_deliveries`; `coordinator_has_no_mark_buttons`; `partner_marks_delivery_with_put_and_reloads` (confere método, URL e corpo); `switches_to_previous_month` (refaz o GET com `?mes=`); `obs_is_rendered_as_text` (`<b>x</b>` aparece literal); `redirects_on_401_and_403`.
- [ ] **Step 2:** `cd web && npx vitest run` → FAIL nos novos.
- [ ] **Step 3:** implementar (estilos seguindo `.perf*`/`.team*`).
- [ ] **Step 4:** `cd web && npx vitest run && npm run build` → PASS e build limpo. Conferência visual no Vite (porta 5179) com `fetch` simulado para coordenador e para sócio.
- [ ] **Step 5:** commit `feat(web): metas da coordenação`.

### Task 8: Publicar (só com confirmação do usuário)

- [ ] Juntar em `main` e enviar.
- [ ] VPS: `mailboxes.json` com `coordenador: true` (Rafael) e `socio: true` (Rodrigo, Kauê), via `sudo -n -u opc`, com backup antes.
- [ ] `./deploy.sh`; conferir: papéis pelo `loadMailboxes` no contêiner, `/painel/coordenacao` 200, `/api/desempenho/coordenacao` 401 sem sessão, sem `warn`/`error` no log, `coordenacao.json` criado após o primeiro refresh e a primeira leitura do quadro.
