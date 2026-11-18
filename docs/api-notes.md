# Notas de API (Task 1)

## Wootdesk (Chatwoot) — verificado em 2026-11-17
Header `api_access_token`. Conta 3. Perfil do token: administrator.
| Métrica | Endpoint | Campo |
|---|---|---|
| Abertas | `GET /api/v1/accounts/3/conversations/meta?status=open` | `meta.all_count` |
| Sem atribuição | idem | `meta.unassigned_count` |
| 1ª resposta (hoje, s) | `GET /api/v2/accounts/3/reports/summary?type=account&since&until` | `avg_first_response_time` |
| Por agente | `GET /api/v1/accounts/3/conversations?status=open&assignee_type=assigned&page=N` | `data.payload[].meta.assignee.name` |
Atenção: a lista de conversas traz texto de mensagens e dados de contato. O coletor descarta tudo, exceto o nome do responsável.

## Bom Controle — BLOQUEADO
A API Key cobre só módulos Financeiro e CRM (NFe/NFSe). Não há módulo de Service Desk. Aguardando resposta do suporte.

## 3CX — verificado em 2026-11-17 (XAPI, v20 Update 10)
Token: `POST /connect/token` (client_credentials), escopo `xapi`, validade ~60 min. Client precisa da função `system_admins` (com a função `users` tudo dá 403).
| Métrica | Endpoint | Observação |
|---|---|---|
| Chamadas ativas | `GET /xapi/v1/ActiveCalls?$select=Id,Status,Callee` | `Status == 'Talking'` |
| Na fila | idem + `Queues?$select=Number` | chamadas não 'Talking' com `Callee` = nº de fila. **Heurística não validada com fila real**: conferir com chamada em espera. |
| Agentes | `GET /xapi/v1/Users?$select=DisplayName,IsRegistered,CurrentProfileName,Enabled` | **Nunca pedir a entidade completa**: traz VMPIN e senhas de ramal. |
| Perdidas hoje | `ReportQueuePerformanceOverview/Pbx.GetQueuePerformanceOverviewData(periodFrom,periodTo,queueDns='',waitInterval='0:00:00')` | Recebidas - atendidas por fila (totais da fila se repetem por agente: usar max). Só filas em `THREECX_COUNTED_QUEUES` (padrão 8000). Exige a função `system_owners` + `Reports` (com `system_admins` dá 403). Validado 2026-11-18: 5 perdidas na Fila Diurno. |
| Push (Call Control API) | não testado | polling de 30s por enquanto |

Atenção: só um token ativo por vez. Qualquer outro uso do mesmo client (sonda, outra ferramenta) derruba o token do painel.
