# Fechamento por meta + pré-visualização — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O e-mail do fechamento leva a tabela por meta de cada técnico, e o sócio vê o e-mail antes de confirmar o envio.

**Architecture:** `CoordStore.recordTeam` passa a guardar um retrato por meta; `buildFechamentoMail` monta a tabela; o serviço separa "preparar" de "enviar" e expõe a prévia por uma rota GET; a tela mostra a prévia no cartão com Confirmar/Cancelar.

**Tech Stack:** Node/TypeScript, zod, Fastify, vitest; React + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-11-fechamento-por-meta-design.md`

## Global Constraints

- Sem R$. Conteúdo (nomes, %, observações) nunca em log. Nomes e observações escapados no HTML (`esc`).
- Células: `{valor}% ✔` (atingida), `{valor}% quase lá`, `{valor}% atenção`, `{valor}% abaixo`; `poucos casos` quando `fewCases`; `sem dados` quando `value === null`. Percentual no formato pt-BR já usado (`pct`).
- Colunas, nesta ordem: Pessoa, No prazo, Reabertura, 1ª resposta, Satisfação, Respondidas, Variável.
- Nota quando o mês não tem detalhe: `O detalhe por meta não foi guardado para este mês.`
- Botões da prévia: `Confirmar envio`, `Cancelar`. Aviso de reenvio: `Já enviado por {nome} em {dd/mm hh:mm}; confirmar envia de novo.`
- Tela: `npx tsc --noEmit` (nunca `tsc -b`).

## Review Focus

- Mês gravado antes desta mudança (`equipe.metas` ausente no JSON): o store carrega sem erro e o e-mail sai no formato antigo com a nota.
- Pessoa no `pessoas` sem entrada em `metas` (ex.: entrou no cadastro no fim do mês): linha com `sem dados` nas metas e o % do variável.
- Prévia aberta e depois entrega desmarcada para pendente: o envio é recusado pelo servidor (o envio revalida tudo).
- Observação com `<script>` na prévia: aparece escapada e o HTML é exibido em `iframe` com `sandbox` (sem scripts).
- Falha da rota de prévia: mensagem de erro no cartão, nada enviado.

---

### Task 1: Guardar o retrato por meta

**Files:**
- Modify: `server/src/desempenho/coordStore.ts`, `server/src/desempenho/service.ts` (bloco que chama `recordTeam`, ~l.313)
- Test: `server/test/coordStore.test.ts`, `server/test/desempenhoService.test.ts`

**Interfaces:**
- Produces (em `coordStore.ts`):
```ts
export interface MetaSnapshot { value: number | null; situation: Situation | null; fewCases: boolean }
/** Person → metric id → snapshot. */
export type TeamMetas = Record<string, Partial<Record<MetricId, MetaSnapshot>>>;
// CoordMonth.equipe ganha: metas?: TeamMetas
recordTeam(month: string, media: number | null, pessoas: Record<string, number | null>, at: Date, metas?: TeamMetas): void;
```
`Situation` de `./status.js`, `MetricId` de `./service.js` (import de tipo). Schema zod: `metas` opcional (`.optional()`), `situation` = enum das 4 situações ou null. `changed` também compara `metas` (JSON).

- [ ] **Step 1: Testes**
  - coordStore: `records_and_reloads_metas` (grava com metas, novo `CoordStore` no mesmo arquivo → `month(m).equipe.metas` igual); `loads_month_saved_without_metas` (JSON antigo sem `metas` → `equipe.metas` undefined, media intacta); `saves_when_only_metas_change`.
  - desempenhoService: no teste que já confere a gravação da média ao atualizar, conferir que `coord.month(mês).equipe.metas[pessoa].prazo` tem `{ value, situation, fewCases }` igual ao `MetricView` da mesma pessoa.
- [ ] **Step 2:** `cd server && npx vitest run test/coordStore.test.ts test/desempenhoService.test.ts` → FAIL.
- [ ] **Step 3:** Implementar; no serviço, montar `metas` a partir de `people` (`teamEstimates`).
- [ ] **Step 4:** Mesmo comando → PASS; `npx tsc --noEmit -p server` limpo.
- [ ] **Step 5: Commit** `feat(coordenacao): guardar o resultado por meta do mês`

### Task 2: E-mail com a tabela por meta

**Files:**
- Modify: `server/src/desempenho/fechamento.ts`, `server/src/desempenho/service.ts` (`sendFechamento` passa `metas`)
- Test: `server/test/fechamento.test.ts` (novo), `server/test/desempenhoService.test.ts`

**Interfaces:**
- Consumes: `TeamMetas`, `MetaSnapshot` (Task 1)
- Produces: `FechamentoData.metas: TeamMetas | null`

- [ ] **Step 1: Testes** em `fechamento.test.ts` (dados montados no teste):
  - `html_has_table_per_goal_with_cells` → contém `No prazo`, `1ª resposta`, `91% ✔`, `88% quase lá`, `poucos casos`, `Média da equipe`.
  - `text_has_one_line_per_person_with_goals` → linha de Victor contém `no prazo 91% ✔` e `variável 90%`.
  - `person_without_metas_shows_sem_dados` → linha da pessoa com `sem dados` nas metas e o variável dela.
  - `without_metas_keeps_old_layout_and_note` (`metas: null`) → contém `- Victor: 90%` e a nota.
  - `escapes_names_in_table` → nome `<b>` aparece como `&#60;b&#62;`.
  - desempenhoService `sends_closed_month_and_records_it`: gravar metas no `ready()` e conferir que o texto enviado tem a linha por meta.
- [ ] **Step 2:** `cd server && npx vitest run test/fechamento.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `cd server && npx vitest run` → PASS.
- [ ] **Step 5: Commit** `feat(coordenacao): tabela por meta no e-mail do fechamento`

### Task 3: Prévia no servidor

**Files:**
- Modify: `server/src/desempenho/service.ts`, `server/src/http.ts`
- Test: `server/test/desempenhoService.test.ts`, `server/test/http.test.ts`

**Interfaces:**
- Produces:
```ts
export interface FechamentoPreview { to: string; cc: string | null; subject: string; html: string }
previewFechamento(email: string): FechamentoPreview | Exclude<SendResult, 'ok'>; // no serviço e na interface do http
```
  `sendFechamento` e `previewFechamento` usam a mesma função interna `prepareFechamento(email)` (checagens + `buildFechamentoMail`); a prévia não envia nem grava.
- Rota: `GET /api/desempenho/coordenacao/fechamento/preview` (requireSession, `cache-control: no-store`) → 200 com o `FechamentoPreview`; `forbidden` → 403; outros → 409 `{ error }`; sem `previewFechamento` → 403.

- [ ] **Step 1: Testes**
  - serviço: `preview_matches_what_is_sent` (prévia `subject`/`html` iguais ao enviado depois, mesmo `now`); `preview_does_not_send_or_record` (`sent` vazio, `envio` null); `preview_refuses_like_send` (forbidden / entregas_pendentes / sem_equipe).
  - http: `fechamento_preview_routes_results_to_status_codes` (200 com corpo; 403; 409 com error).
- [ ] **Step 2:** `cd server && npx vitest run test/desempenhoService.test.ts test/http.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `cd server && npx vitest run` → PASS; `npx tsc --noEmit -p server` limpo.
- [ ] **Step 5: Commit** `feat(coordenacao): prévia do fechamento antes do envio`

### Task 4: Tela — prévia com Confirmar/Cancelar

**Files:**
- Modify: `web/src/components/Coordenacao.tsx` (`Fechamento`), `web/src/theme.css`
- Test: `web/src/components/Coordenacao.test.tsx`

**Interfaces:**
- Consumes: rota de prévia (Task 3) → `{ to, cc, subject, html }`

Comportamento: botão do cartão (mesmo texto de hoje) busca a prévia; mostra no cartão "Para: {to}" (+ " · cópia: {cc}" se houver), "Assunto: {subject}", `<iframe title="Prévia do e-mail" sandbox="" srcDoc={html}>`, aviso de reenvio se `view.envio`, e `Confirmar envio` (POST de hoje) / `Cancelar` (fecha a prévia). Erro na prévia → mesmas mensagens de `SEND_ERROR`/`SEND_FAILED`. Remove o `window.confirm`.

- [ ] **Step 1: Testes** (ajustar os do bloco `fechamento ao financeiro`):
  - `shows_preview_before_sending` → clicar no botão: aparece `Assunto: …`, iframe com título `Prévia do e-mail`; nenhum POST ainda.
  - `confirm_sends_and_cancel_closes` → `Confirmar envio` faz o POST e mostra `Enviado ao financeiro.`; em outro render, `Cancelar` some com a prévia sem POST.
  - `resend_warns_in_preview` (substitui o teste do `confirm`) → com `envio`, a prévia mostra `Já enviado por Marcos em …; confirmar envia de novo.`
  - `preview_error_shows_message` → prévia 409 `entregas_pendentes` → `Ainda há entregas pendentes neste mês.`
- [ ] **Step 2:** `cd web && npx vitest run src/components/Coordenacao.test.tsx` → FAIL.
- [ ] **Step 3:** Implementar (iframe com altura fixa ~420px, largura 100%, fundo branco).
- [ ] **Step 4:** `cd web && npx vitest run && npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(web): prévia do fechamento com confirmar e cancelar`

### Depois
Revisão final do branch, merge na main e deploy só com autorização do usuário.
