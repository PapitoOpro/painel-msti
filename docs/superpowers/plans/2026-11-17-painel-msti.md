# Painel MSTI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Painel web em tempo quase real que centraliza Wootdesk (Chatwoot), Bom Controle e 3CX para os gestores da MSTI.

**Architecture:** Backend Node com um coletor por fonte (poll 30s), cache em memória, falha isolada por fonte e push ao navegador via SSE. Front React/Vite servido pelo mesmo processo. Login por código de e-mail no próprio app, com lista de autorizados. Sem banco.

**Tech Stack:** TypeScript (strict), Node 22, Fastify, zod, vitest, undici (fetch), nodemailer, React + Vite, Docker Compose, Caddy.

**Spec:** Resumo "Entendimento final" aprovado na conversa de 2026-11-17 (sem arquivo separado).

## Global Constraints

- Linguagem: TypeScript strict ponta a ponta; type hints obrigatórios (sem `any`).
- Fontes: Wootdesk `https://app.wootdesk.com.br` conta `3`; Bom Controle `https://new.bomcontrole.com.br`; 3CX `https://msti.my3cx.com.br:5001` (v20 Update 10).
- Polling: 30s por fonte. Sem banco, sem histórico.
- Privacidade (revisada em 2026-11-18, Task 12): visão geral e TV mostram só nº da conversa e nome do contato. Últimas mensagens só ao clicar, só para o gestor logado, repassadas na hora (sem cache nem log). Telefone nunca, nem mascarado. Gravação/transcrição do 3CX nunca. Risco LGPD registrado: dados de clientes visíveis ao gestor.
- Chaves só no backend (variáveis de ambiente), nunca no navegador nem no Git. `.env` no `.gitignore`.
- Logs estruturados em JSON (pino). Erros tratados explicitamente, sem `catch` vazio.
- Login: código por e-mail, só `@mstiautomacao.com.br`, lista de autorizados em `ALLOWED_EMAILS`.
- Visual: logo MSTI; cores #630D91, #4A00A8, #260059, #000673, destaque #B81CFF; tema escuro (TV) e claro opcional; responsivo/PWA.
- Hospedagem: Oracle Always Free em conta da MSTI, Docker + Caddy (HTTPS), subdomínio `painel.mstiautomacao.com.br`.
- Decisão de login: no app (não Cloudflare Access), porque o domínio está no Wix e o Access exigiria mover o DNS.

## Review Focus

- Uma fonte devolve 401/timeout/JSON inesperado: só o card dela vira `down`, os outros seguem. (Task 3)
- Token do 3CX expira (60 min): renova sozinho sem derrubar o card. (Task 6)
- Resposta de API com campos extras de dados pessoais (telefone, texto): o coletor descarta, nunca repassa. (Tasks 4–6)
- Código de e-mail errado, expirado, reutilizado ou e-mail fora da lista: acesso negado, sem revelar se o e-mail existe. (Task 8)
- Muitas tentativas de código: bloqueio por rate limit. (Task 8)
- Queda do SSE no navegador: reconecta e mostra "desatualizado" se `updatedAt` > 90s. (Task 9)
- Mensagem que chega sexta 17:55 e segunda feriado: o relógio só começa no próximo dia útil às 9h. (Task 12)

---

### Task 1: Sondagem das APIs (gera fixtures)

**Files:**
- Create: `scripts/probe-wootdesk.ts`, `scripts/probe-bomcontrole.ts`, `scripts/probe-3cx.ts`
- Create: `server/test/fixtures/*.json` (respostas reais, com dados pessoais removidos)

**Interfaces:**
- Produces: fixtures JSON e a lista final de endpoints por fonte, registrada em `docs/api-notes.md` (uma linha por métrica do MVP: endpoint, parâmetros, campo usado).

- [ ] **Step 1:** Com as chaves em `.env` local, cada script chama os endpoints candidatos e grava a resposta em fixture.
  - Wootdesk (Chatwoot): `GET /api/v1/accounts/3/conversations/meta?status=open`, `GET /api/v1/accounts/3/agents`, `GET /api/v2/accounts/3/reports/summary`, resumo por agente. Header `api_access_token`.
  - 3CX: `POST /connect/token` (client_credentials); depois ler o Swagger de `/xapi/v1` e escolher os endpoints de fila, chamadas ativas e presença.
  - Bom Controle: ler a doc da API Key; localizar listagem de tickets filtrável por status, responsável e prioridade.
- [ ] **Step 2:** Revisar as fixtures e apagar qualquer telefone, e-mail ou texto de mensagem.
- [ ] **Step 3:** Preencher `docs/api-notes.md`. Se alguma métrica não existir na API, marcar "indisponível" e decidir com o usuário (card reduzido ou plano B).
- [ ] **Step 4:** Confirmar se a Call Control API está disponível (push). Se não, 3CX fica em polling.
- [ ] **Step 5:** Commit `chore: api probes and fixtures`.

Este é o único ponto com risco real. As Tasks 4–6 só começam depois dele.

### Task 2: Esqueleto e configuração

**Files:**
- Create: `package.json` (workspaces `server`, `web`), `tsconfig.base.json`, `.gitignore`, `.env.example`
- Create: `server/src/config.ts`, `server/src/types.ts`, `server/src/logger.ts`
- Test: `server/test/config.test.ts`

**Interfaces:**
- Produces:
  - `loadConfig(env: NodeJS.ProcessEnv): Config` (lança erro listando as variáveis ausentes)
  - `type SourceId = 'wootdesk' | 'bomcontrole' | 'threecx'`
  - `type SourceState<T> = { status: 'ok' | 'down'; data: T | null; updatedAt: string | null; error?: string }`
  - `interface WootdeskData { open: number; unassigned: number; firstResponseAvgSec: number | null; byAgent: { name: string; open: number }[] }`
  - `interface BomControleData { open: number; byResponsible: { name: string; count: number }[]; byPriority: { priority: string; count: number }[] }`
  - `interface ThreeCxData { activeCalls: number; missedToday: number; queueWaiting: number; agents: { name: string; status: string }[] }`
  - `interface Collector<T> { id: SourceId; collect(): Promise<T> }`
  - `interface Snapshot { wootdesk: SourceState<WootdeskData>; bomcontrole: SourceState<BomControleData>; threecx: SourceState<ThreeCxData> }`

- [ ] **Step 1:** Teste `loadConfig` retorna a config com env completo e lança erro nomeando `WOOTDESK_TOKEN` quando falta.
- [ ] **Step 2:** Rodar `npx vitest run server/test/config.test.ts`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `config.ts` com zod. Variáveis: `PORT`, `POLL_INTERVAL_MS` (padrão 30000), `WOOTDESK_URL`, `WOOTDESK_ACCOUNT_ID`, `WOOTDESK_TOKEN`, `BOMCONTROLE_URL`, `BOMCONTROLE_API_KEY`, `THREECX_URL`, `THREECX_CLIENT_ID`, `THREECX_CLIENT_SECRET`, `ALLOWED_EMAILS`, `SESSION_SECRET`, `SMTP_*`.
- [ ] **Step 4:** Rodar o teste. Esperado: PASS.
- [ ] **Step 5:** `git init` e commit `feat: project skeleton and config`.

### Task 3: Store e agendador com falha isolada

**Files:**
- Create: `server/src/store.ts`, `server/src/scheduler.ts`
- Test: `server/test/scheduler.test.ts`

**Interfaces:**
- Consumes: `Collector<T>`, `SourceState<T>`, `Snapshot` (Task 2)
- Produces:
  - `class Store { get(): Snapshot; set<K extends SourceId>(id: K, s: Snapshot[K]): void; subscribe(fn: (s: Snapshot) => void): () => void }`
  - `startScheduler(collectors: Collector<unknown>[], store: Store, intervalMs: number, now?: () => Date): { stop(): void }`

- [ ] **Step 1:** Testes com timers falsos:
  - `collector_ok_sets_status_ok_and_updatedAt`
  - `collector_throwing_sets_down_keeps_last_data_and_other_sources_unaffected`
  - `collector_timeout_after_10s_sets_down`
  - `subscribers_notified_on_each_change`
- [ ] **Step 2:** Rodar. Esperado: FAIL.
- [ ] **Step 3:** Implementar. Cada coletor roda em loop próprio, com timeout de 10s por coleta e nenhuma sobreposição de execuções. Em erro, `status: 'down'`, mantém `data` anterior, grava `error` curto e loga em JSON.
- [ ] **Step 4:** Rodar. Esperado: PASS.
- [ ] **Step 5:** Commit `feat: store and failure-isolated scheduler`.

### Task 4: Coletor Wootdesk

**Files:**
- Create: `server/src/collectors/wootdesk.ts`
- Test: `server/test/wootdesk.test.ts` (usa fixtures da Task 1)

**Interfaces:**
- Consumes: `Config`, `Collector`, `WootdeskData`
- Produces: `createWootdeskCollector(cfg: Config, fetchFn?: typeof fetch): Collector<WootdeskData>`

- [ ] **Step 1:** Testes: `maps_fixture_to_WootdeskData` (valores exatos da fixture), `drops_unknown_personal_fields`, `throws_on_http_401`.
- [ ] **Step 2:** Rodar. Esperado: FAIL.
- [ ] **Step 3:** Implementar com os endpoints definidos em `docs/api-notes.md`. Validar a resposta com zod e devolver só os campos de `WootdeskData`.
- [ ] **Step 4:** Rodar. Esperado: PASS.
- [ ] **Step 5:** Commit `feat: wootdesk collector`.

### Task 5: Coletor Bom Controle

**Files:**
- Create: `server/src/collectors/bomcontrole.ts`
- Test: `server/test/bomcontrole.test.ts`

**Interfaces:**
- Produces: `createBomControleCollector(cfg: Config, fetchFn?: typeof fetch): Collector<BomControleData>`

- [ ] **Step 1:** Testes: `maps_fixture_to_BomControleData` (contagens por responsável e prioridade), `ignores_closed_tickets`, `throws_on_http_error`.
- [ ] **Step 2:** Rodar. Esperado: FAIL.
- [ ] **Step 3:** Implementar conforme `docs/api-notes.md`. Paginar se a API paginar. Sem SLA. Descartar descrições e textos de ticket.
- [ ] **Step 4:** Rodar. Esperado: PASS.
- [ ] **Step 5:** Commit `feat: bomcontrole collector`.

### Task 6: Coletor 3CX

**Files:**
- Create: `server/src/collectors/threecx.ts`
- Test: `server/test/threecx.test.ts`

**Interfaces:**
- Produces: `createThreeCxCollector(cfg: Config, fetchFn?: typeof fetch, now?: () => number): Collector<ThreeCxData>`

- [ ] **Step 1:** Testes: `maps_fixture_to_ThreeCxData`, `requests_token_once_and_reuses_until_expiry`, `renews_token_after_60min`, `drops_phone_numbers_from_active_calls`, `throws_on_401_after_one_renewal_retry`.
- [ ] **Step 2:** Rodar. Esperado: FAIL.
- [ ] **Step 3:** Implementar com `POST /connect/token` (`client_credentials`), cache do token com margem de 5 min, e os endpoints da Task 1. Agentes só com nome e status. Aceitar certificado normal (sem desligar a verificação TLS).
- [ ] **Step 4:** Rodar. Esperado: PASS.
- [ ] **Step 5:** Commit `feat: 3cx collector`.

### Task 7: HTTP, SSE e healthcheck

**Files:**
- Create: `server/src/http.ts`, `server/src/main.ts`
- Test: `server/test/http.test.ts`

**Interfaces:**
- Consumes: `Store`, `Config`, `requireSession` (Task 8)
- Produces: `buildServer(deps: { store: Store; config: Config }): FastifyInstance` com `GET /healthz` (público), `GET /api/snapshot`, `GET /api/stream` (SSE, evento `snapshot`, heartbeat a cada 15s). Serve `web/dist` como estático.

- [ ] **Step 1:** Testes: `healthz_returns_200_without_auth`, `snapshot_requires_session`, `stream_sends_initial_snapshot_then_updates`.
- [ ] **Step 2:** Rodar. Esperado: FAIL.
- [ ] **Step 3:** Implementar e ligar tudo em `main.ts` (coletores, agendador, servidor, encerramento limpo).
- [ ] **Step 4:** Rodar. Esperado: PASS.
- [ ] **Step 5:** Commit `feat: http api and sse`.

### Task 8: Login por código de e-mail

**Files:**
- Create: `server/src/auth.ts`, `server/src/mailer.ts`
- Test: `server/test/auth.test.ts`

**Interfaces:**
- Produces:
  - `POST /auth/request` `{ email }`. Resposta sempre `204`, enviando código só se o e-mail estiver em `ALLOWED_EMAILS`.
  - `POST /auth/verify` `{ email, code }`. Em sucesso, cookie de sessão assinado, `HttpOnly`, `Secure`, `SameSite=Lax`, 12h.
  - `requireSession(req, reply): Promise<void>` (hook do Fastify)

- [ ] **Step 1:** Testes: `unknown_email_gets_204_and_no_mail`, `valid_code_creates_session`, `wrong_code_rejected`, `expired_code_rejected_after_10min`, `code_cannot_be_reused`, `rate_limit_blocks_after_5_attempts_per_15min`.
- [ ] **Step 2:** Rodar. Esperado: FAIL.
- [ ] **Step 3:** Implementar. Código de 6 dígitos gerado com `crypto.randomInt`, guardado só como hash com validade de 10 min, em memória. Rate limit por e-mail e por IP.
- [ ] **Step 4:** Rodar. Esperado: PASS.
- [ ] **Step 5:** Commit `feat: email code login`.

### Task 9: Interface

**Files:**
- Create: `web/` (Vite + React): `src/App.tsx`, `src/hooks/useSnapshot.ts`, `src/components/{SourceCard,Login}.tsx`, `src/theme.css`, `public/logo.svg`, `public/manifest.webmanifest`
- Test: `web/src/hooks/useSnapshot.test.ts`

**Interfaces:**
- Consumes: `GET /api/stream` (Task 7), tipos `Snapshot`
- Produces: `useSnapshot(): { snapshot: Snapshot | null; stale: boolean }`

- [ ] **Step 1:** Testes: `stale_true_when_updatedAt_older_than_90s`, `reconnects_after_stream_error`, `down_source_renders_unavailable_with_last_update_time`.
- [ ] **Step 2:** Rodar. Esperado: FAIL.
- [ ] **Step 3:** Implementar três cards (Wootdesk, Bom Controle, 3CX) com a paleta MSTI, tema escuro por padrão e alternância para claro. Layout em grade responsivo, legível a 3 metros em TV, e modo tela cheia. Cada card mostra "indisponível desde HH:MM" quando `down`.
- [ ] **Step 4:** Rodar. Esperado: PASS. Conferir no navegador (desktop, celular e 1920×1080).
- [ ] **Step 5:** Commit `feat: dashboard ui`.

### Task 10: Deploy no Oracle

**Files:**
- Create: `Dockerfile`, `deploy/docker-compose.yml`, `deploy/Caddyfile`, `deploy/README-deploy.md` (só o passo a passo mínimo)

- [ ] **Step 1:** Dockerfile multi-stage (build do web + server, imagem final enxuta, usuário não-root).
- [ ] **Step 2:** Compose com `app` e `caddy`; `.env` fora do Git; volume só para dados do Caddy.
- [ ] **Step 3:** Conta Oracle Always Free em nome da MSTI. VM ARM com Ubuntu. Abrir só as portas 80 e 443 (e 22 restrita ao seu IP).
- [ ] **Step 4:** Registro DNS no Wix: `painel` apontando para o IP da VM. Caddy emite o HTTPS.
- [ ] **Step 5:** Pedir à Telepol para liberar a porta 5001 do 3CX só para o IP da VM.
- [ ] **Step 6:** Verificação: `curl https://painel.mstiautomacao.com.br/healthz` retorna 200; login real de um gestor; os três cards com dados.
- [ ] **Step 7:** Commit `chore: docker and deploy files`.

### Task 11: Aceite e operação

- [ ] **Step 1:** Rodar uma semana em paralelo ao uso normal, comparando os números do painel com as telas originais (Wootdesk, Bom Controle, 3CX).
- [ ] **Step 2:** Derrubar uma fonte de propósito (token inválido) e confirmar que só o card dela cai e volta sozinho.
- [ ] **Step 3:** Backup do `.env` e do repositório; documentar o dono de cada chave e como rotacionar.
- [ ] **Step 4:** Acompanhar uso de CPU e RAM da VM nas primeiras semanas (risco de recolhimento do Oracle). Decidir migrar para VPS paga se houver instabilidade.
- [ ] **Step 5:** Demonstração aos gestores e lista de ajustes pós-MVP.

---

### Task 12: Prazos de resposta, status da equipe e conversas (pós-MVP)

Decisões do usuário (2026-11-18): prazo único de **10 min**, "perto do limite" a partir de 80%; atendimento **seg a sex, 9h às 18h (America/Sao_Paulo)**; mensagens fora do horário não têm contagem, entram no bloco "Fora do horário" e o relógio começa às 9h do próximo dia útil; feriados em lista de configuração; uma equipe técnica só (sem setores); status online/ocupado/offline com aviso de mudança.

**Files:**
- Create: `server/src/businessHours.ts`, `server/src/sla.ts`, `server/src/statusTracker.ts`
- Modify: `server/src/collectors/wootdesk.ts`, `server/src/types.ts`, `server/src/config.ts`, `server/src/http.ts`, `web/src/App.tsx`, `web/src/theme.css`
- Test: `server/test/businessHours.test.ts`, `server/test/sla.test.ts`, `server/test/statusTracker.test.ts`, `server/test/conversationRoute.test.ts`

**Interfaces:**
- Produces:
  - `isBusinessTime(d: Date, holidays: string[]): boolean`
  - `businessMinutesBetween(from: Date, to: Date, holidays: string[]): number`
  - `classifyConversation(waitingSince: number | null, now: Date, cfg: { limitMin: number; holidays: string[] }): 'waiting_customer' | 'outside_hours' | 'ok' | 'near' | 'overdue'`
  - `class StatusTracker { update(agents: { name: string; status: 'online' | 'busy' | 'offline' }[], now: Date): void; recent(): StatusEvent[] }`
  - `GET /api/conversations/:id/messages` (sessão obrigatória; devolve até 6 `{ out: boolean; who: string; ts: number; text: string }`, sem telefone, sem anexos, sem cache, sem log do corpo)
  - Config: `SLA_LIMIT_MIN` (padrão 10), `BUSINESS_HOURS_START` (09:00), `BUSINESS_HOURS_END` (18:00), `HOLIDAYS` (datas YYYY-MM-DD separadas por vírgula)

- [ ] **Step 1:** Testes de `businessHours`: `sunday_has_zero_business_minutes`, `friday_17_55_to_monday_09_05_is_10_minutes`, `holiday_is_skipped`, `boundaries_09_00_inclusive_18_00_exclusive`, `uses_sao_paulo_time_not_utc`.
- [ ] **Step 2:** Rodar (FAIL), implementar `businessHours.ts`, rodar (PASS).
- [ ] **Step 3:** Testes de `classifyConversation`: `message_in_hours_over_10_is_overdue`, `at_8_minutes_is_near`, `received_out_of_hours_is_outside_hours_until_09_00_then_counts`, `null_waiting_since_is_waiting_customer`. Implementar e rodar.
- [ ] **Step 4:** Testes de `StatusTracker`: `first_update_emits_no_events`, `change_emits_event_with_from_and_to`, `keeps_last_200_events`. Implementar e rodar.
- [ ] **Step 5:** Estender `WootdeskData` com `agentsStatus`, `sla` (`{ overdue, near, outsideHours: { count, oldestAt } }` com nº da conversa e nome do contato) e ajustar os testes do coletor com novas fixtures sanitizadas. Ignorar contas que não são atendentes (lista `IGNORE_AGENTS`).
- [ ] **Step 6:** Testes da rota de mensagens: `requires_session`, `rejects_non_numeric_id`, `output_has_no_phone_or_attachments`, `does_not_cache`. Implementar e rodar.
- [ ] **Step 7:** Front: faixa "N fora do prazo", bloco "Fora do horário", chips de equipe com destaque de mudança de status, lista de conversas com abertura das mensagens ao clicar, bipe e título da aba. Testes de componente.
- [ ] **Step 8:** Rodar a suíte inteira, validar com dados reais e commitar.

**Riscos a validar antes de concluir:**
- Com o bot respondendo, `waiting_since` pode ser zerado por mensagens do bot e não refletir a espera pela resposta humana. Validar com conversas reais antes de confiar no número.
- Exibir contato e mensagens na tela do gestor: dados de clientes (LGPD). Aprovado pelo usuário em 2026-11-18.

## Cronograma estimado

| Semana | Tasks |
|---|---|
| 1 | 1 (sondagem), 2, 3, 4 |
| 2 | 5, 6, 7, 8 |
| 3 | 9, 10, 11 |

Se a Task 1 revelar uma métrica indisponível, o prazo muda e eu aviso antes de seguir.
