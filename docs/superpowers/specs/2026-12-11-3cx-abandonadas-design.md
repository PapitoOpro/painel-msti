# 3CX — lista de abandonadas e retorno — desenho

Data: 11/12/2026 · Status: aprovado pelo usuário

## Intenção
O gestor quer acompanhar ligações abandonadas e se a equipe retornou. A regra para metas (junto/no lugar da reabertura, atribuição) ainda não foi decidida: por ora é **só métrica no painel, fora das metas e do variável**.

## O que muda
- No card do 3CX, o número **"Perdidas hoje"** fica clicável (mesmo padrão do Bom Controle, `Stat` clicável) e abre abaixo a lista das abandonadas de hoje.
- Cada linha: hora do abandono, nome do contato (quando o 3CX tem na agenda), telefone e situação:
  - **Retornada por X às hh:mm** — ligação de saída para o mesmo número, depois do abandono, atendida;
  - **Tentou retornar (X às hh:mm)** — houve saída para o número, nenhuma atendida;
  - **Cliente ligou de novo · X hh:mm** — nova entrada do mesmo número atendida por um ramal;
  - **Sem retorno** — nenhuma das anteriores.
  Prioridade quando há mais de um sinal: retornada > cliente ligou de novo > tentou retornar > sem retorno.
- Ordem: mais recente primeiro.

## Regras
- Fonte: `ReportCallLogData/Pbx.GetCallLogData` (hoje, fuso São Paulo, `hidePcalls=true`, paginado com `$top/$skip`). O relatório `GetAbandonedQueueCallsData` vem vazio e não é usado.
- Abandonada = ligação (`MainCallHistoryId`) que passou por fila contada (`THREECX_COUNTED_QUEUES`, padrão 8000) sem nenhum segmento `CallType=Extension` com `Answered=true`. Conferido em 11/12: 33 em 7 dias, igual a recebidas − atendidas do relatório de fila. A Fila Plantão (8003) fica fora, como hoje.
- Mesmo número = últimos 10 dígitos. Agente = nome do ramal sem "(ramal)"; ramais em `IGNORE_AGENTS` não contam como retorno.
- O número "Perdidas hoje" continua vindo do relatório de fila; se a lista falhar, o número aparece sem lista (não clicável).

## Privacidade
O telefone e o nome do contato passam a ir ao navegador, só para usuário logado. Até aqui o coletor nunca devolvia telefone. Não vão para log.

## Fora
Metas/variável, Fila Plantão, dias anteriores, retorno por WhatsApp (o 3CX não vê; em 7 dias 8 de 33 ficaram sem sinal por telefone).

## Abordagens
- **Histórico de ligações no coletor (escolhida):** dado completo, bate com a contagem atual.
- Relatório de abandonadas do 3CX: vem vazio.
- Montar a partir das chamadas ativas a cada 30 s: perde abandonos curtos e não vê retornos.
