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

## 3CX — pendente
Aguardando client_id/secret (XAPI, ramal "painel").
