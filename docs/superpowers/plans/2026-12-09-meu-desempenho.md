# Meu desempenho — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tela "Meu desempenho" no painel, que mostra a cada técnico do suporte só os próprios números contra as metas do guia de suporte.

**Architecture:** um módulo novo no servidor (`server/src/desempenho/`) junta três fontes e calcula, por pessoa:
- o CSV diário "prazo de resolucao" do Bom Controle, lido da caixa do painel;
- as reaberturas vistas pelo leitor do quadro web;
- conversas e pesquisa de satisfação do Wootdesk.

`GET /api/desempenho` devolve só os números da pessoa da sessão. Antes disso, o leitor atual do "Tickets por agente" passa a ignorar CSVs de outro formato. Essa correção é publicada sozinha, primeiro.

**Tech Stack:** TypeScript, Node, Fastify 5, zod, imapflow, vitest; web em React 19 + Vite + @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-12-09-meu-desempenho-design.md`

## Global Constraints

- Só o suporte vê o botão e a rota. O suporte são as linhas de `data/mailboxes.json` com `suporte: true`. Fora dele, `/api/desempenho` responde 403.
- `/api/desempenho` devolve só a pessoa da sessão. Nenhum número de colega, nenhum ranking.
- Título, descrição, resposta e cliente do CSV são descartados na leitura. Nunca são gravados, logados nem enviados ao navegador.
- Horário útil: seg–sex, 9h–18h, fuso São Paulo, feriados de `config.sla.holidays`, sempre via `server/src/businessHours.ts`.
- Limites de prazo:
  - Normal: 540 min úteis. Crítica e Alta: 1620 min úteis.
  - Prioridade desconhecida ou vazia usa 540 e gera `logger.warn`.
- Tipos de projeto ficam fora da conta. A lista vem da env `DESEMPENHO_PROJECT_TYPES`, separada por vírgula. O padrão é: `Instalação,Atualização,Reinstalação,Treinamento,Acompanhamento inicial,Reativação,Troca de CNPJ`. A comparação é por "contém", sem acento e sem diferença de maiúsculas.
- 1ª resposta: alvo de 30 min úteis. Conversas de grupo (identificador terminando em `@g.us`) ficam fora.
- Alvos de cada meta: prazo ≥ 85; reabertura ≤ 10; 1ª resposta ≥ 90; satisfação 4–5 ≥ 85; respondidas ≥ 20. A trava de qualidade aplica com média < 4,0.
- Faixas: resultado ÷ alvo.
  - ≥ 1 → `atingida`
  - ≥ 0,9 → `quase`
  - ≥ 0,7 → `atencao`
  - abaixo disso → `abaixo`

  Nas metas de máximo, a razão é 1 quando o resultado ≤ alvo; acima disso, a razão é alvo ÷ resultado.
- Com menos de 5 casos no mês, a meta mostra "poucos casos ainda", sem valor nem situação.
- Mês: o mês atual no fuso de São Paulo. O chamado conta no mês em que foi aberto.
- Textos fixos da tela:
  - "Meu desempenho" e "Qualidade e rotina — avaliada pelo gestor".
  - "poucos casos ainda" e "sem dados agora".
  - "Prazo medido até a última interação registrada no chamado."
  - "Com satisfação abaixo de 4,0, esta meta não conta."
  - "Onde focar:", "Para terminar:" e "Todas as metas atingidas. Continue assim."
- Logs em JSON via `server/src/logger.ts` (pino), sem dado de cliente.
- Não commitar arquivos de `data/`, o CSV real nem os `.js` gerados em `web/src/` (estão como untracked).
- O CSV real de teste fica fora do repositório: `C:\Users\rafae\OneDrive\Documentos\Relatorios Bom Controle\anexo_relatorio_agendado_e0140c29-91e5-4cbf-94c9-380d485d69f6.csv`. Ele serve só para a verificação manual da Task 2; o fixture commitado é sintético.

## Review Focus

1. **Assunto em comum:** o CSV novo e o "Tickets por agente" chegam com o mesmo começo de assunto. Cada leitor deve pegar o seu, mesmo quando o outro é o mais recente. O teste fica na Task 1.
2. **Texto livre embaralhado:** a descrição pode ter `;`, quebra de linha e linha começando com dígitos seguidos de `;`. Isso não pode criar chamado fantasma nem perder chamado. O teste fica na Task 2.
3. **Virada do mês:** no 1º CSV de um mês novo, os chamados abertos do mês anterior vão para "Para terminar" e saem do prazo. O teste fica na Task 4.
4. **Pessoa sem casos ou fonte fora do ar:** sem nenhum chamado ou conversa, a tela mostra "poucos casos ainda". Com o Wootdesk falhando, mostra "sem dados agora" na linha, e a tela continua de pé. Os testes ficam nas Tasks 7 e 9.
5. **Cadastro e sessão:** e-mail fora do suporte, ou `mailboxes.json` ilegível, dá 403 e esconde o botão, sem erro 500. Os testes ficam nas Tasks 3 e 8.

---

### Task 1: Leitor de relatório escolhe o CSV pelo conteúdo (publicar sozinho)

**Files:**
- Modify: `server/src/collectors/bomcontroleReport.ts:79-114`
- Modify: `server/src/main.ts:34`
- Test: `server/test/bomcontroleReport.test.ts` (criar)

**Interfaces:**
- Produces:
  - `firstAccepted(candidates: MailReport[], accept: (csv: string) => boolean): MailReport | null`
  - `createMailboxReportFetcher(cfg: ReportMailbox, sender: string, opts?: { subject?: string; encoding?: 'latin1' | 'utf-8'; accept?: (csv: string) => boolean }): ReportFetcher`
  - `isAgentReport(csv: string): boolean`, que testa se o CSV começa com `Tickets por agente`.

- [ ] **Step 1: Escrever os testes que falham.**
  - `first_accepted_skips_newer_csv_of_another_format`: dois candidatos, do mais novo para o mais antigo; o mais novo começa com `\uFEFFCodigoTicket;`. Com `accept = isAgentReport`, a função devolve o mais antigo.
  - `first_accepted_returns_null_when_none_match`.
  - `is_agent_report_rejects_bom_and_other_headers`.
- [ ] **Step 2:** `cd server && npx vitest run test/bomcontroleReport.test.ts`. Esperado: FAIL (export inexistente).
- [ ] **Step 3: Implementar.**
  - O fetcher percorre os até 5 e-mails mais novos e decodifica cada CSV no `encoding`, que por padrão é `latin1`.
  - Em `utf-8`, remove o BOM.
  - Devolve o primeiro cujo `accept(csv)` for verdadeiro; o `accept` padrão é `isAgentReport`.
  - Em `main.ts`, o uso atual fica igual, mas com `accept: isAgentReport` explícito.
- [ ] **Step 4:** `npx vitest run`. Esperado: tudo PASS. `npm run build`. Esperado: sem erros.
- [ ] **Step 5: Commit** `fix(bomcontrole): relatório agendado escolhido pelo conteúdo do CSV`.
- [ ] **Step 6: Publicar só esta task.**
  - Push e `./deploy.sh` na VPS, com confirmação do usuário antes do push.
  - Avisar que o agendamento diário para painel@ já pode ser criado.

### Task 2: Leitura do CSV "prazo de resolucao"

**Files:**
- Create: `server/src/desempenho/prazoCsv.ts`
- Test: `server/test/prazoCsv.test.ts`
- Create: `server/test/fixtures/prazo_resolucao.csv` (sintético, UTF-8 com BOM, cabeçalho de 23 colunas igual ao da spec)

**Interfaces:**
- Produces:
```ts
export interface PrazoTicket {
  id: number; agent: string; priority: string; type: string; stage: string;
  openedAt: string; lastInteractionAt: string; concludedAt?: string; // ISO UTC
  deleted: boolean; reopened: boolean;
}
export function isPrazoReport(csv: string): boolean; // cabeçalho (sem BOM) começa com "CodigoTicket;"
export function parsePrazoCsv(csv: string): { tickets: PrazoTicket[]; skipped: number };
```

- [ ] **Step 1: Montar o fixture sintético.** Ele tem 4 chamados com nomes inventados:
  - (a) uma linha normal, concluída;
  - (b) descrição em várias linhas, com `;`, HTML e uma linha interna `123;abc`;
  - (c) sem DataConclusao, etapa `Fazendo`, prioridade `Critica`;
  - (d) `Excluido = True`.

  Datas no formato `dd/mm/aaaa hh:mm:ss`, horário de São Paulo.
- [ ] **Step 2: Escrever os testes que falham.**
  - `parses_all_tickets_including_multiline_free_text`: devolve 4 tickets e `skipped = 0`.
  - `reads_tail_fields_from_the_end`: no ticket (c), `concludedAt` é `undefined`, `stage === 'Fazendo'`, `priority === 'Critica'` e `type` bate com o fixture.
  - `converts_sao_paulo_time_to_utc`: `01/12/2026 08:47:04` vira `2026-12-01T11:47:04.000Z`.
  - `does_not_keep_free_text`: `JSON.stringify(result)` não contém o título nem a descrição do fixture.
  - `is_prazo_report_accepts_bom_header_and_rejects_agent_report`.
- [ ] **Step 3:** `npx vitest run test/prazoCsv.test.ts`. Esperado: FAIL.
- [ ] **Step 4: Implementar.** Regra da spec:
  - um registro começa em linha que casa `^\d+;` e acaba antes da próxima dessas linhas;
  - as 14 colunas finais são lidas com uma regex ancorada no fim, que exige True/False, datas e números;
  - o registro só é aceito se esse padrão casar, porque isso descarta a falsa linha `123;abc`;
  - `agent` e `priority` vêm do trio `;\d+;<nome>;<prioridade>;` que fica imediatamente antes de `<TipoTicket>;<Prioridade>;<TextoResposta>`. Na prática: localizar `CodigoResponsavel;NomeResponsavel;NomePrioridade;TipoTicket;Prioridade;` pela última ocorrência de `;\d+;[^;\n]+;[^;\n]+;[^;\n]*;[^;\n]+;` antes do bloco final, desde que os testes passem;
  - registro rejeitado soma em `skipped`.
- [ ] **Step 5:** os testes passam.
- [ ] **Step 6: Verificação manual com o CSV real** (o resultado não é commitado). Rodar: `npx tsx -e "import {readFileSync} from 'node:fs';import {parsePrazoCsv} from './src/desempenho/prazoCsv.ts';const r=parsePrazoCsv(readFileSync(process.argv[1],'utf8'));console.log(r.tickets.length,r.skipped)" "<caminho do CSV real>"`. Esperado: `198 0`.
- [ ] **Step 7: Commit** `feat(desempenho): leitura do CSV de prazo de resolução`.

### Task 3: Cadastro do suporte e `/auth/me`

**Files:**
- Modify: `server/src/collectors/bomcontroleMailboxes.ts` (schema)
- Modify: `server/src/auth.ts:86-89` (resposta de `/auth/me`; novo decorator)
- Modify: `server/src/http.ts` (`ServerDeps.isSupport`)
- Test: `server/test/auth.test.ts`, `server/test/bomcontroleMailboxes.test.ts` (criar se não existir)

**Interfaces:**
- Produces:
  - `Mailbox` ganha `suporte: boolean` (padrão `false`) e `wootdeskName?: string`.
  - `export function supportPerson(mailboxes: Mailbox[], email: string): Mailbox | null`: devolve a linha com o e-mail em minúsculas e `suporte: true`.
  - `registerAuth(app, opts)` com `opts.isSupport?: (email: string) => boolean`.
  - `/auth/me` devolve `{ email, suporte: boolean }`.
  - O decorator `app.sessionEmail(req: FastifyRequest): string | null` fica disponível para as rotas.
- Consumes: `loadMailboxes(path)`.

- [ ] **Step 1: Testes que falham.**
  - `mailboxes_default_suporte_false`.
  - `support_person_matches_case_insensitive_and_requires_flag`.
  - `auth_me_reports_suporte_true_only_for_support`.
  - `auth_me_suporte_false_when_isSupport_throws`, em que o `isSupport` lança erro, como um `mailboxes.json` ilegível.
- [ ] **Step 2:** a rodada falha.
- [ ] **Step 3: Implementar.** `isSupport` é envolvido em try/catch, e erro conta como `false`. `buildServer` repassa `deps.isSupport` para `registerAuth`.
- [ ] **Step 4:** a rodada passa e o build fica limpo.
- [ ] **Step 5: Commit** `feat(auth): /auth/me informa se a pessoa é do suporte`.

### Task 4: Regra de prazo e virada do mês

**Files:**
- Modify: `server/src/businessHours.ts` (novo helper)
- Create: `server/src/desempenho/prazo.ts`
- Create: `server/src/desempenho/prazoStore.ts`
- Test: `server/test/businessHours.test.ts`, `server/test/prazo.test.ts`, `server/test/prazoStore.test.ts`

**Interfaces:**
- Consumes: `PrazoTicket` (Task 2).
- Produces:
```ts
// businessHours.ts
export function addBusinessMinutes(from: Date, minutes: number, holidays: string[]): Date;
// prazo.ts
export interface PrazoRules { holidays: string[]; projectTypes: string[] }
export function limitMinutes(priority: string): number; // 540 | 1620
export function isProject(type: string, projectTypes: string[]): boolean;
export interface ToFinish { id: number; priority: string; overdueMin: number; dueToday: boolean }
export interface PrazoResult { ok: number; total: number; concluded: number; toFinish: ToFinish[] }
export function evaluatePrazo(month: PrazoTicket[], carryOver: PrazoTicket[], agent: string, now: Date, rules: PrazoRules): PrazoResult;
// prazoStore.ts
export class PrazoStore {
  constructor(file: string);
  update(tickets: PrazoTicket[], receivedAt: Date): void;          // persiste
  applyBoard(openIds: Set<number>): void;                          // remove do carryOver quem não está mais aberto
  get(): { month: string; receivedAt: string | null; tickets: PrazoTicket[]; carryOver: PrazoTicket[] };
}
```

- [ ] **Step 1: Testes de `addBusinessMinutes`, que falham.**
  - `add_business_minutes_skips_night_and_weekend`: sexta 17h30 + 60 min dá segunda 9h30.
  - `add_business_minutes_from_before_opening`: 7h + 540 min dá 18h do mesmo dia útil.
- [ ] **Step 2: Testes de `evaluatePrazo`, que falham.**
  - `normal_within_540_business_minutes_is_ok`.
  - `critica_uses_1620`.
  - `unknown_priority_uses_normal_limit`.
  - `project_types_are_excluded_accent_insensitive`: `Instalação do Sistema TOTVS CHEF` é excluído, e `Instala��o` não quebra nada.
  - `deleted_and_other_agents_are_excluded`.
  - `open_past_limit_counts_as_late_and_goes_to_toFinish`.
  - `open_within_limit_is_pending_and_listed_when_due_today`.
  - `carry_over_only_feeds_toFinish`.
- [ ] **Step 3: Testes de `PrazoStore`, que falham.**
  - `new_month_moves_unconcluded_previous_tickets_to_carry_over`: um CSV de 30/11 e depois um CSV de 01/12. Os abertos de novembro vão para `carryOver`; os concluídos não.
  - `apply_board_drops_carry_over_not_open`.
  - `persists_and_reloads_without_free_text`.
- [ ] **Step 4:** os testes falham, e então implementar. O arquivo é `data/desempenho-chamados.json`, gravado de forma atômica (escreve em tmp e faz rename). O mês vem do `openedAt` no fuso de São Paulo.
- [ ] **Step 5:** os testes passam.
- [ ] **Step 6: Commit** `feat(desempenho): regra de prazo e virada do mês`.

### Task 5: Reaberturas a partir do quadro web

**Files:**
- Create: `server/src/desempenho/reopens.ts`
- Test: `server/test/reopens.test.ts`

**Interfaces:**
- Produces:
```ts
export interface StageObservation { id: number; agent: string | null; closed: boolean }
export class ReopenTracker {
  constructor(file: string);
  observe(items: StageObservation[], at: Date): void; // persiste
  count(agent: string, month: string /* YYYY-MM */): number;
}
```

- [ ] **Step 1: Testes que falham.**
  - `closed_then_open_is_one_reopen_for_who_closed_it`: concluído por Victor e reaberto com Rildo conta para Victor.
  - `first_sighting_is_never_a_reopen`.
  - `feito_to_fechado_is_not_a_reopen`.
  - `same_reopen_not_counted_twice_on_repeated_polls`.
  - `missing_id_in_a_poll_changes_nothing`.
  - `count_filters_by_month_of_reopen`.
  - `prunes_state_older_than_90_days`.
- [ ] **Step 2: Implementar.**
  - O estado fica em `data/desempenho-reaberturas.json`, no formato `{ stages: Record<id, { closed, agent, closedBy, seenAt }>, reopens: { id, agent, at }[] }`.
  - `closedBy` recebe `agent` quando o chamado passa para concluído.
- [ ] **Step 3:** os testes passam.
- [ ] **Step 4: Commit** `feat(desempenho): contagem de reaberturas`.

### Task 6: Situação de cada meta

**Files:**
- Create: `server/src/desempenho/status.ts`
- Test: `server/test/desempenhoStatus.test.ts`

**Interfaces:**
- Produces:
```ts
export type Situation = 'atingida' | 'quase' | 'atencao' | 'abaixo';
export function situation(result: number, target: number, kind: 'min' | 'max'): Situation;
export const MIN_CASES = 5;
```

- [ ] **Step 1: Testes que falham.**
  - `situation(85,85,'min')` dá `atingida`.
  - `situation(77,85,'min')` dá `quase` (0,906).
  - `situation(60,85,'min')` dá `atencao` (0,706).
  - `situation(59,85,'min')` dá `abaixo`.
  - `situation(0,10,'max')` dá `atingida`.
  - `situation(12,10,'max')` dá `atencao` (0,833).
  - `situation(11,10,'max')` dá `quase`.
- [ ] **Step 2:** implementar até os testes passarem.
- [ ] **Step 3: Commit** `feat(desempenho): faixas de situação`.

### Task 7: Números do Wootdesk por pessoa

**Files:**
- Create: `server/src/desempenho/wootdeskStats.ts`
- Create: `server/test/fixtures/wootdesk_conversations_all_page1.json`, `server/test/fixtures/wootdesk_csat_responses.json`, `server/test/fixtures/wootdesk_csat_metrics.json` (sintéticos)
- Test: `server/test/wootdeskStats.test.ts`

**Interfaces:**
- Consumes: `businessMinutesBetween`; `Config['wootdesk']`.
- Produces:
```ts
export interface WootdeskPersonStats {
  firstResponse: { ok: number; total: number };
  csat: { good: number; total: number; avg: number | null; sent: number };
}
export type WootdeskStatsFetcher = () => Promise<Map<string, WootdeskPersonStats>>; // chave: nome do agente no Wootdesk
export function createWootdeskStats(cfg: Config['wootdesk'], holidays: string[], fetchFn?: typeof fetch, now?: () => Date): WootdeskStatsFetcher;
```

- [ ] **Step 1: Sondar a API.**
  - Rodar um script em `scratchpad`, fora do repositório, que imprime só as chaves das respostas e nenhum valor de cliente.
  - Endpoints: `GET /api/v1/accounts/{id}/conversations?status=all&assignee_type=all&page=1`, `GET /api/v1/accounts/{id}/csat_survey_responses?since&until&page=1` e `GET .../csat_survey_responses/metrics?since&until&user_ids[]=<id>`.
  - Anotar no topo de `wootdeskStats.ts` se `metrics` filtra por agente. Os campos esperados são `created_at`, `first_reply_created_at`, `last_activity_at`, `last_resolved_at`, `status`, `meta.assignee.name`, `meta.sender.identifier`, `rating` e `assigned_agent.name`.
- [ ] **Step 2: Montar os fixtures sintéticos** com a forma real anotada e escrever os testes que falham.
  - `first_response_counts_business_minutes_and_excludes_groups`: uma conversa às 17h50 com resposta às 9h05 do dia seguinte tem 15 min úteis e conta como ok.
  - `unanswered_past_30_counts_late_unanswered_within_is_pending`.
  - `only_conversations_created_this_month`: a paginação para quando a página inteira tem `last_activity_at` anterior ao início do mês.
  - `csat_good_is_rating_4_or_5_and_avg`.
  - `sent_uses_metrics_per_agent_or_falls_back_to_resolved_conversations`.
  - `http_error_rejects`.
- [ ] **Step 3: Implementar.** Limite de 40 páginas; o resto segue o padrão de `get()` de `collectors/wootdesk.ts`.
- [ ] **Step 4:** os testes passam.
- [ ] **Step 5: Commit** `feat(desempenho): 1ª resposta e satisfação por pessoa`.

### Task 8: Serviço, montagem da visão e `GET /api/desempenho`

**Files:**
- Create: `server/src/desempenho/service.ts`
- Modify: `server/src/config.ts` (env `DESEMPENHO_PROJECT_TYPES` com o padrão das Global Constraints, `DESEMPENHO_REFRESH_MS`, padrão 600000)
- Modify: `server/src/http.ts` (rota e shell `/painel/desempenho`)
- Modify: `server/src/main.ts`: fetcher do CSV com `accept: isPrazoReport`, `encoding: 'utf-8'`; o `boardFetcher` envolvido para também chamar `reopens.observe` e `prazoStore.applyBoard`; um `setInterval` de refresh parado no `shutdown`
- Test: `server/test/desempenhoService.test.ts`, `server/test/http.test.ts`

**Interfaces:**
- Consumes: as Tasks 2 a 7 e `supportPerson` (Task 3).
- Produces:
```ts
export type MetricId = 'prazo' | 'reabertura' | 'primeiraResposta' | 'satisfacao' | 'respondidas';
export interface MetricView {
  id: MetricId; value: number | null; target: number; kind: 'min' | 'max';
  cases: number; fewCases: boolean; situation: Situation | null; available: boolean; updatedAt: string | null;
}
export interface DesempenhoView {
  person: string; month: string; metrics: MetricView[];
  satisfacaoMedia: number | null; lockWarning: boolean;
  focus: MetricId[]; toFinish: ToFinish[];
}
export function buildView(person: Mailbox, inputs: { prazo: PrazoResult | null; reopens: number | null;
  woot: WootdeskPersonStats | null; prazoAt: string | null; wootAt: string | null; month: string }): DesempenhoView;
export function createDesempenhoService(deps: {
  loadMailboxes: () => Mailbox[]; fetchCsv: ReportFetcher; prazo: PrazoStore; reopens: ReopenTracker;
  woot: WootdeskStatsFetcher; rules: PrazoRules; now?: () => Date;
}): { refresh(): Promise<void>; viewFor(email: string): DesempenhoView | null };
// http.ts ServerDeps
desempenho?: { viewFor(email: string): DesempenhoView | null };
```

- [ ] **Step 1: Testes de `buildView`, que falham.**
  - `percent_values_and_situations_per_metric`.
  - `reopen_rate_denominator_is_concluded_plus_reopened`.
  - `less_than_5_cases_sets_fewCases_and_null_situation`.
  - `lock_warning_when_avg_below_4`.
  - `focus_lists_atencao_and_abaixo_worst_first`.
  - `missing_source_marks_metric_unavailable`.
- [ ] **Step 2: Testes do serviço, que falham.**
  - `view_for_non_support_is_null`.
  - `woot_failure_keeps_last_good_data_and_logs`.
  - `csv_with_same_receivedAt_is_not_reprocessed`.
- [ ] **Step 3: Testes de http, que falham.**
  - `desempenho_requires_session`: 401.
  - `desempenho_403_for_non_support`.
  - `desempenho_returns_only_session_person`: o `viewFor` é chamado com o e-mail da sessão.
  - `painel_desempenho_serves_spa_shell`.
- [ ] **Step 4: Implementar.**
  - `viewFor` usa `supportPerson`; o nome no Bom Controle é `name`, e no Wootdesk é `wootdeskName ?? name`.
  - Na rota, `viewFor` nulo vira 403 e a resposta leva `cache-control: no-store`.
  - Falha do CSV ou do Wootdesk gera `logger.warn` e mantém os últimos dados bons.
  - Cada CSV novo também alimenta `reopens.observe`, com `closed = concludedAt !== undefined`. É o reforço da spec. Adicionar o teste `csv_feeds_reopen_tracker`.
- [ ] **Step 5:** `npx vitest run` passa e `npm run build` fica limpo.
- [ ] **Step 6: Commit** `feat(desempenho): /api/desempenho por pessoa logada`.

### Task 9: Tela e botão

**Files:**
- Modify: `web/src/route.ts`: `Route` ganha `'desempenho'` para `/^\/painel\/desempenho\/?$/`; `/painel` continua `'painel'`
- Modify: `web/src/main.tsx` (renderiza `<Desempenho />`)
- Modify: `web/src/components/TechBar.tsx`: o link "Meu desempenho" (`/painel/desempenho`) só aparece com `suporte: true`; `Tool` ganha `'desempenho'`
- Create: `web/src/components/Desempenho.tsx`, `web/src/types.ts` (tipos `DesempenhoView`, iguais aos do servidor)
- Modify: `web/src/theme.css` (barras do termômetro com os tokens atuais; responsivo até 360 px)
- Test: `web/src/route.test.ts`, `web/src/components/TechBar.test.tsx`, `web/src/components/Desempenho.test.tsx`

**Interfaces:**
- Consumes: `GET /api/desempenho` e `GET /auth/me` (Tasks 3 e 8).

- [ ] **Step 1: Testes que falham.**
  - `routeOf('/painel/desempenho')` dá `'desempenho'`.
  - `shows_meu_desempenho_only_for_support`.
  - `renders_each_metric_with_value_target_and_situation_label`: os rótulos são `atingida` → "✔", `quase` → "quase lá", `atencao` → "atenção" e `abaixo` → "abaixo".
  - `few_cases_shows_text`.
  - `unavailable_shows_sem_dados_agora`.
  - `lock_warning_text`.
  - `focus_and_to_finish_lists`: o chamado aparece como `#4512 Crítica`, sem título.
  - `all_met_shows_positive_message`.
  - `401_redirects_to_login_with_next`.
  - `403_redirects_to_painel`.
- [ ] **Step 2:** `cd web && npx vitest run`. Esperado: FAIL.
- [ ] **Step 3: Implementar** com os textos exatos das Global Constraints e a linha fixa "Qualidade e rotina — avaliada pelo gestor".
- [ ] **Step 4:** os testes passam e `npm run build` fica limpo.
- [ ] **Step 5: Verificação visual.** Subir o `vite` de dev com `/api/desempenho` mockado e tirar print em 1440 px e 390 px, nos temas escuro e claro.
- [ ] **Step 6: Commit** `feat(web): tela Meu desempenho`.

### Task 10: Publicar e conferir

- [ ] **Step 1: Ajustar o `mailboxes.json` na VPS**, com confirmação do usuário. É o arquivo do volume de dados do painel, o mesmo diretório de `bomcontrole-events.json`.
  - `suporte: true` em victor@, rildo@, thiago@ e gabriela@.
  - `wootdeskName: "Gabriela"` em gabriela@.
- [ ] **Step 2: Publicar.** Push, `./deploy.sh` e `docker compose logs painel --since 5m`, sem `error`.
- [ ] **Step 3: Conferir em produção.**
  - Com uma sessão do suporte, `/painel/desempenho` mostra os números.
  - Com rafael@, o botão some e a rota dá 403.
- [ ] **Step 4: Conferir o CSV de produção.** Depois que o 1º CSV agendado chegar, ele aparece no log como lido (`tickets`, `skipped` = 0), e o "Tickets por agente" segue atualizando.
