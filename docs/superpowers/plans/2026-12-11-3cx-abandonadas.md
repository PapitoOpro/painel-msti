# 3CX — lista de abandonadas e retorno — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Perdidas hoje" no card do 3CX fica clicável e lista as abandonadas de hoje com telefone, contato e situação do retorno.

**Architecture:** Uma função pura classifica as linhas do histórico de ligações do 3CX (`GetCallLogData`) em abandonadas + situação. O coletor existente busca o histórico de hoje a cada leitura e devolve `abandonedToday` no `ThreeCxData`. A tela reaproveita `Stat` com `onClick` (padrão do Bom Controle).

**Tech Stack:** Node/TypeScript, zod, vitest (server); React + Testing Library (web).

**Spec:** `docs/superpowers/specs/2026-12-11-3cx-abandonadas-design.md`

## Global Constraints

- Só filas de `cfg.threecx.countedQueues` (padrão `8000`); período = hoje, fuso São Paulo (`startOfTodaySaoPaulo` já existe em `threecx.ts`).
- Fora das metas: nada em `server/src/desempenho/`.
- Telefone/contato só dentro de `abandonedToday`; nunca em log. Os campos `Caller`/`Callee` continuam fora da saída.
- Ramais de `cfg.threecx.ignoreAgents` não contam como retorno.
- Textos da tela em português, exatamente: `Retornada por {agente} às {hh:mm}`, `Tentou retornar ({agente} às {hh:mm})`, `Cliente ligou de novo · {agente} {hh:mm}`, `Sem retorno`.
- Tipos duplicados em `server/src/types.ts` e `web/src/types.ts`: mudar os dois iguais.

## Review Focus

- Mesmo telefone abandonado duas vezes hoje: cada abandono vira uma linha; um retorno depois do 2º vale para os dois (comparação é "depois do abandono").
- Ligação de saída **antes** do abandono para o mesmo número não conta como retorno.
- Número com prefixo de discagem (`011999990000` × `11999990000`): casar pelos últimos 10 dígitos.
- Falha no histórico (HTTP erro/forma inesperada) não derruba o card: `abandonedToday: null`, número continua.
- Ligação abandonada que passou só pela Fila Plantão (8003) não aparece.

---

### Task 1: Classificador de abandonadas (função pura)

**Files:**
- Create: `server/src/collectors/threecxAbandoned.ts`
- Modify: `server/src/types.ts` (após `ThreeCxAnswered`)
- Test: `server/test/threecxAbandoned.test.ts`

**Interfaces:**
- Produces (em `types.ts`, server e web):
```ts
export type AbandonedOutcome = 'retornada' | 'clienteLigou' | 'tentou' | 'semRetorno';
export interface ThreeCxAbandoned {
  /** ISO time the abandoned call started. */
  at: string;
  /** Caller number as 3CX gives it (SourceCallerId). */
  phone: string;
  /** Contact name from the 3CX phonebook; null when unknown. */
  contact: string | null;
  outcome: AbandonedOutcome;
  /** Agent behind the outcome, without "(ramal)"; null for semRetorno. */
  agent: string | null;
  /** ISO time of that outcome call; null for semRetorno. */
  outcomeAt: string | null;
}
```
- Produces (em `threecxAbandoned.ts`):
```ts
export const callLogRowSchema: z.ZodType<CallLogRow>; // campos abaixo, todos nullable/optional exceto MainCallHistoryId, StartTime
export interface CallLogRow { MainCallHistoryId: string; StartTime: string; Direction?: string|null; CallType?: string|null; Answered?: boolean|null; SourceCallerId?: string|null; SourceDisplayName?: string|null; DestinationDn?: string|null; DestinationCallerId?: string|null; DestinationDisplayName?: string|null; Reason?: string|null }
export function classifyAbandoned(rows: CallLogRow[], counted: Set<string>, ignored: Set<string>): ThreeCxAbandoned[];
```

Regras (do spec):
- Agrupar por `MainCallHistoryId`. Abandonada = grupo com segmento `CallType==='Queue'` e `DestinationDn ∈ counted`, e **sem** segmento `CallType==='Extension' && Answered`.
- `at` = menor `StartTime` do grupo; `phone` = `SourceCallerId` do segmento de fila.
- `contact`: de `Reason` em qualquer segmento, regex `/Inbound: (.+?) \((\d+)\)/`; usar o nome só se não for só dígitos; senão `null`.
- Mesmo número = `phone.replace(/\D/g,'').slice(-10)`.
- Retorno (só linhas com `StartTime` > `at`):
  - saída: `Direction==='Outbound'` e número de `DestinationCallerId` igual; agente = `SourceDisplayName` sem `/\s*\(\d+\)$/`; ignorar se agente ∈ `ignored`.
  - cliente ligou de novo: outro grupo com o mesmo `SourceCallerId` e segmento `CallType==='Extension' && Answered`; agente = `DestinationDisplayName` desse segmento sem `(ramal)`.
- Prioridade: saída atendida → `retornada`; senão nova entrada atendida → `clienteLigou`; senão saída não atendida → `tentou`; senão `semRetorno`. Em cada situação, usar o **primeiro** evento (menor `StartTime`) para `agent`/`outcomeAt`.
- Ordem do resultado: `at` decrescente.

- [ ] **Step 1: Testes que falham** em `server/test/threecxAbandoned.test.ts`, com linhas montadas no próprio teste (helper `row(partial)`), `counted = new Set(['8000'])`, `ignored = new Set(['Telepol Manutenção'])`:
  - `marks_returned_when_outbound_after_abandon_was_answered` → `{ outcome: 'retornada', agent: 'Victor', outcomeAt: <hora da saída> }`
  - `marks_client_called_again_when_new_inbound_answered` → `outcome: 'clienteLigou'`, `agent: 'Thiago'`
  - `marks_tried_when_outbound_unanswered` → `outcome: 'tentou'`
  - `prefers_returned_over_client_called_again` (ambos presentes) → `'retornada'`
  - `ignores_outbound_before_abandon` → `'semRetorno'`
  - `matches_numbers_by_last_10_digits` (saída para `011999990000`, abandono de `11999990000`) → `'retornada'`
  - `ignores_calls_answered_by_an_extension` → grupo com segmento Extension atendido não aparece
  - `ignores_queues_not_counted` (fila `8003`) → `[]`
  - `ignores_outbound_from_ignored_agent` (`Telepol Manutenção (1099)`) → `'semRetorno'`
  - `reads_contact_from_reason_and_null_when_only_digits` → `contact: 'João - Kamada San'` e `null`
  - `each_abandon_of_same_number_is_a_row_sorted_newest_first` → 2 linhas, mais nova primeiro, ambas `'retornada'` com uma saída depois da 2ª
- [ ] **Step 2:** `cd server && npx vitest run test/threecxAbandoned.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar tipos + `callLogRowSchema` + `classifyAbandoned`.
- [ ] **Step 4:** Mesmo comando → PASS.
- [ ] **Step 5: Commit** `feat(threecx): classificar abandonadas e retorno pelo histórico`

### Task 2: Coletor devolve `abandonedToday`

**Files:**
- Modify: `server/src/collectors/threecx.ts`, `server/src/types.ts` (`ThreeCxData`), `web/src/types.ts` (tipos da Task 1 + campo)
- Create: `server/test/fixtures/threecx_calllog.json` (números fictícios, 1 abandonada retornada, 1 sem retorno, 1 atendida)
- Test: `server/test/threecx.test.ts`

**Interfaces:**
- Consumes: `classifyAbandoned`, `callLogRowSchema` (Task 1)
- Produces: `ThreeCxData.abandonedToday: ThreeCxAbandoned[] | null` (null = histórico indisponível)

- [ ] **Step 1: Testes** em `threecx.test.ts`:
  - `setup` responde `url.includes('ReportCallLogData')` com `opts.callLog ?? json(fx('calllog'))`.
  - `maps_fixture_to_ThreeCxData`: acrescentar `abandonedToday` esperado da fixture.
  - `requests_today_call_log_with_pagination`: fixture de 1000 linhas na 1ª página → há 2ª requisição com `$skip=1000`; a URL contém `periodFrom=` do início do dia SP e `hidePcalls=true`.
  - `call_log_failure_keeps_card_and_sets_null`: `callLog: json({}, 500)` → `abandonedToday: null`, `missedToday` mantém o valor.
  - `never_outputs_caller_or_callee_numbers`: manter; checar só a saída sem `abandonedToday` (`const { abandonedToday, ...rest } = data`).
- [ ] **Step 2:** `cd server && npx vitest run test/threecx.test.ts` → FAIL.
- [ ] **Step 3:** No coletor: `async function abandonedToday(counted, ignored): Promise<ThreeCxAbandoned[] | null>` — mesmo padrão de `queueReport` (try/catch, `logger.warn` só com a mensagem de erro, sem números). Path: `/xapi/v1/ReportCallLogData/Pbx.GetCallLogData(periodFrom=${iso(startOfTodaySaoPaulo(to))},periodTo=${iso(to)},sourceType=0,sourceFilter='',destinationType=0,destinationFilter='',callsType=0,callTimeFilterType=0,callTimeFilterFrom='0:00:00',callTimeFilterTo='0:00:00',hidePcalls=true)?$top=1000&$skip=${skip}`; parar quando a página vier com menos de 1000; limite de 10 páginas.
- [ ] **Step 4:** `cd server && npx vitest run` → todos PASS; `npx tsc --noEmit -p server` sem erros.
- [ ] **Step 5: Commit** `feat(threecx): coletor envia abandonadas de hoje`

### Task 3: Tela — "Perdidas hoje" clicável com a lista

**Files:**
- Modify: `web/src/components/ThreeCxPanel.tsx`, `web/src/theme.css` (se precisar de classe para a situação)
- Test: `web/src/components/ThreeCxPanel.test.tsx`

**Interfaces:**
- Consumes: `ThreeCxData.abandonedToday` (Task 2)

Comportamento:
- `Stat "Perdidas hoje"` recebe `onClick`/`pressed` só quando `abandonedToday` não é null; clicar alterna a lista (`useState<boolean>`).
- Lista logo abaixo dos números, título `Abandonadas hoje`; vazia → `Nenhuma abandonada hoje.`
- Linha: `hh:mm` do `at` (fuso São Paulo, `toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })`), contato (se houver) e telefone, e o texto da situação (Global Constraints). Classe de cor: `retornada` ok, `clienteLigou` ok, `tentou` warn, `semRetorno` bad (reusar `tag--warn`/`tag--bad` existentes; criar `tag--ok` se não existir).

- [ ] **Step 1: Testes** em `ThreeCxPanel.test.tsx` (`base` ganha `abandonedToday: null`):
  - `missed_is_not_clickable_when_call_log_unavailable` → não há `button` com nome `/Perdidas hoje/`.
  - `clicking_missed_lists_abandoned_with_outcome`: com 2 itens (`retornada` Victor e `semRetorno`), clicar → aparecem `Retornada por Victor às 09:31`, `Sem retorno`, o telefone e o contato.
  - `shows_empty_message_when_no_abandoned` → `Nenhuma abandonada hoje.`
- [ ] **Step 2:** `cd web && npx vitest run src/components/ThreeCxPanel.test.tsx` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `cd web && npx vitest run` → PASS; `cd web && npx tsc --noEmit` sem erros (não usar `tsc -b`: gera .js soltos em `web/src`).
- [ ] **Step 5: Commit** `feat(web): lista de abandonadas no card do 3CX`

### Depois das tasks
Deploy na VPS só com autorização do usuário: `ssh ... 'cd ~/msti/msti-vps && ./deploy.sh'`.
