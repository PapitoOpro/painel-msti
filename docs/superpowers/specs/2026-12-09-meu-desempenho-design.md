# Meu desempenho — desenho

Data: 09/12/2026 · Status: rascunho para aprovação

## Intenção

A MSTI adotou metas para o suporte (guia "MSTI_Metas_Suporte.pdf": variável de até R$ 200, revisão em 31/03). Cada técnico do suporte precisa ver, sozinho e a qualquer hora, como está em relação a essas metas, para saber **o que focar, o que melhorar e o que terminar**. É um **termômetro**: percentuais e situação de cada meta, **sem valores em R$** e sem pretender ser o cálculo oficial do variável.

## Quem usa

- Só o suporte: **Victor, Rildo, Thiago, Gabriela**. O botão "Meu desempenho" não aparece para ninguém mais (Rafael, Karen, Rodrigo, Comercial), e o servidor recusa o acesso (403) para quem não for do suporte.
- Cada pessoa vê **só os próprios números**. Nunca números de colegas nem ranking. O filtro é feito no servidor pela sessão; o navegador nunca recebe dados de outra pessoa.
- O "total da equipe" usado como referência de metas soma apenas os quatro do suporte (não é exibido nesta entrega).

## Metas e regras

Período: **mês atual** (dia 1º até agora, fuso São Paulo). Horário útil em todas as medidas de tempo: seg–sex, 9h–18h, sem feriados (usar `businessMinutesBetween` de `server/src/businessHours.ts`, com a lista de feriados que o painel já usa).

| Meta (peso no guia) | Regra | Alvo | Fonte |
|---|---|---|---|
| Chamados no prazo (35%) | % dos chamados da pessoa resolvidos no prazo | ≥ 85% | CSV "prazo de resolucao" |
| Reabertura (35%, mesma meta) | % dos chamados concluídos da pessoa que foram reabertos | ≤ 10% | log de eventos do painel |
| 1ª resposta (25%) | % das conversas com 1ª resposta em ≤ 30 min úteis | ≥ 90% | Wootdesk |
| Satisfação — notas (30%) | % de avaliações 4 ou 5 | ≥ 85% | Wootdesk CSAT |
| Satisfação — respostas (30%, mesma meta) | avaliações recebidas ÷ pesquisas enviadas | ≥ 20% | Wootdesk CSAT |
| Qualidade e rotina (10%) | avaliada pelo gestor | — | sem dado; linha fixa |

### Prazo
- Tempo = horário útil da **DataAbertura** até a **DataUltimaIteracao** (última interação registrada). Não existe no relatório o momento em que o chamado foi para "Feito"; a tela informa isso em nota: "medido até a última interação registrada no chamado".
- Limite por prioridade, lido de **NomePrioridade**: **Normal 1 dia útil (9 h úteis)**; **Crítica e Alta 3 dias úteis (27 h úteis)**. Prioridade desconhecida ou vazia usa o limite Normal e gera log de aviso (em novembro só apareceram essas três). *(decisão minha)*
- **Mês de contagem**: o chamado conta no mês em que foi **aberto** (o mesmo recorte do CSV "Data criação mensal"). Fechado o mês, o resultado dele congela. *(decisão minha)*
- **Projetos fora da conta**, pelo TipoOcorrencia: Instalação, Atualização, Reinstalação, Treinamento, Acompanhamento inicial, Reativação, Troca de CNPJ/Licença. A lista fica em configuração (não fixa no código), comparando sem acento e sem diferença de maiúsculas.
- Chamado **sem DataConclusao**: se o tempo útil da abertura até agora já passou do limite, conta como **fora do prazo**; se ainda não passou, fica fora da conta (pendente).
- Chamados com Excluido = True são ignorados.
- Chamado é da pessoa pelo **NomeResponsavel** (nome como o Bom Controle mostra, igual ao `name` de `data/mailboxes.json`).
- Linha de base medida em novembro (338 chamados, regra acima): suporte 89,1% no prazo.

### Reabertura
- **Não existe contagem pronta no painel** (o redutor só limpa `closedAt`/`closedBy` quando o chamado volta). É uma peça nova. *(decisão minha)*
- Fonte: o **leitor do quadro web** (`fetchLive`, ligado em produção), que traz `id` (= CodigoTicket) e etapa de todos os chamados em aberto a cada leitura. O painel grava em `data/` a última etapa vista por chamado; chamado visto em etapa concluída (`closedStages`) e depois em etapa aberta = **reabertura**, atribuída a quem estava com ele ao concluir. Reforço: comparar o CSV do dia com o do dia anterior (chamado com DataConclusao que volta sem ela ou em etapa aberta). Reabrir e reconcluir entre duas leituras não é visto — aceitável.
- Conta no **mês da reabertura**. Denominador: chamados da pessoa concluídos no mês (CSV, DataConclusao preenchida) mais os reabertos no mês.
- A coluna **Reaberto** do CSV veio False nos 198 chamados de dezembro; **não é usada** até ser comparada com reaberturas conhecidas (verificação posterior, fora desta entrega).

### 1ª resposta
- Conversas do Wootdesk **criadas no mês**, atribuídas à pessoa, **excluindo grupos** (identificador termina em `@g.us`).
- Tempo útil de `created_at` até `first_reply_created_at`. Conversa sem resposta ainda: se já passou de 30 min úteis, conta como fora; senão fica pendente.
- Linha de base (60 dias até 09/12): equipe 83% em ≤ 30 min.

### Satisfação
- Usa a pesquisa nativa do Wootdesk (nota 1–5, ao encerrar a conversa), por agente atribuído, no mês.
- Se o formato mudar depois para as 4 perguntas do guia (formulário ou bot — decisão em aberto da MSTI), a tela não muda: continua "% notas 4–5" e "% respondidas".
- **Trava de qualidade** do guia: média de satisfação < 4,0, com 5 notas ou mais no mês, → aviso na linha de 1ª resposta ("com satisfação abaixo de 4,0, esta meta não conta").
- Linha de base: 89% de notas 4–5, média 4,56, ~3,6% de resposta.

### Situação de cada meta
Resultado em relação ao alvo, nas faixas do guia, sem R$:

| Resultado ÷ alvo | Situação |
|---|---|
| ≥ 100% | ✔ atingida |
| 90–99% | quase lá |
| 70–89% | atenção |
| < 70% | abaixo |

Para metas de "no máximo" (reabertura ≤ 10%): ≤ alvo = atingida; acima, aplicar as faixas sobre alvo ÷ resultado.

- **Poucos casos**: com menos de 5 casos no mês, a linha mostra "poucos casos ainda" no lugar do percentual e da situação.
- **Sem nota geral ponderada**, para não parecer o cálculo oficial.

## A tela

Botão "Meu desempenho" na barra do painel (`TechBar`), só para o suporte. Abre `/painel/desempenho` no mesmo app.

```
Meu desempenho · dezembro                          atualizado 07:05
───────────────────────────────────────────────────────────────────
 Chamados no prazo     ███████████████░  89%   meta 85%   ✔
 Reabertura            ██░░░░░░░░░░░░░░   4%   máx 10%    ✔
 1ª resposta ≤ 30 min  █████████████░░░  81%   meta 90%   quase lá
 Satisfação 4–5        ██████████████░░  92%   meta 85%   ✔
 Pesquisas respondidas █░░░░░░░░░░░░░░░   4%   meta 20%   abaixo
 Qualidade e rotina    avaliada pelo gestor
───────────────────────────────────────────────────────────────────
 Onde focar: 1ª resposta e pesquisas respondidas
 Para terminar: #4512 Crítica, 2 dias úteis atrasado · #4530 Normal, vence hoje
```

- **Onde focar**: as metas em "atenção" ou "abaixo", da pior para a melhor; se todas atingidas, mensagem positiva curta.
- **Para terminar**: chamados da própria pessoa, sem conclusão, atrasados ou que vencem hoje. Só número, prioridade e atraso/vencimento — **sem título, descrição ou cliente**.
- Cada fonte mostra quando foi atualizada; fonte indisponível mostra "sem dados agora" na linha, sem derrubar a tela.
- Mesma identidade visual do painel (tema escuro, tokens de cor atuais), responsiva até celular.

## Fontes de dados

### CSV "prazo de resolucao" (Bom Controle)
- Agendamento diário para `painel@mstiautomacao.com.br`, filtro "Data criação mensal" (mês atual, zera no dia 1º). Assunto observado: `[BomControle] Tickets - prazo de resolucao`. Remetente: o mesmo do relatório atual.
- Formato: UTF-8 com BOM, separador `;`, 23 colunas fixas (não há como escolher colunas nem aspas):
  `CodigoTicket;TituloTicket;DescricaoTicket;CodigoResponsavel;NomeResponsavel;NomePrioridade;TipoTicket;Prioridade;TextoResposta;ApenasInternoResposta;NomeEtapaAtual;NomeStatusAtual;CodigoCliente;NomeCliente;DataUltimaIteracao;QuantidadeIteracoes;DataCriacao;DataPrevisao;DataConclusao;Excluido;DataAbertura;Reaberto;TipoOcorrencia`
- Título, descrição e resposta trazem quebras de linha, `;` e HTML sem aspas. **Regra de leitura** (validada: 198/198 chamados de dezembro):
  1. Um registro começa em linha que casa `^\d+;` e vai até a próxima.
  2. As **14 últimas colunas** (ApenasInternoResposta … TipoOcorrencia) são lidas a partir do fim do registro, com padrão rígido (True/False, datas `dd/mm/aaaa hh:mm:ss`, números); registro que não casa é descartado e contado em log.
  3. Do começo saem CodigoTicket, CodigoResponsavel, NomeResponsavel e NomePrioridade (o trio vem logo após o texto livre; ler pelo padrão `;\d+;<nome>;<prioridade>;` antes do bloco final, ou pela posição a partir do fim — decisão do construtor, desde que os testes com o CSV real passem).
  4. Título, descrição, resposta, cliente: **descartados na leitura**, nunca gravados nem logados.
- **Virada do mês**: guardar em `data/` o último snapshot reduzido (só campos usados) de cada mês. Chamados sem conclusão do mês anterior **não entram no prazo do mês atual** (contaram no mês de abertura); servem só para "Para terminar". Saem da lista quando o quadro web mostra o chamado (mesmo `id`) em etapa concluída ou quando ele some das etapas em aberto. *(decisão minha)*
- **Conflito com o relatório atual**: o leitor do "Tickets por agente" (`createMailboxReportFetcher`) busca por assunto contendo `[BomControle] Tickets` e pega o CSV mais recente — o novo relatório casa com esse assunto. Antes de o agendamento ir para painel@, o leitor atual precisa **pular CSVs cuja 1ª linha não comece com "Tickets por agente"**, e o novo leitor pega só CSVs cujo cabeçalho comece com `CodigoTicket;`. Esta é a primeira mudança a publicar.

### Wootdesk
- Conversas: `/api/v1/accounts/{id}/conversations` (campos `created_at`, `first_reply_created_at`, `meta.assignee`, `meta.sender.identifier`).
- CSAT: `/api/v1/accounts/{id}/csat_survey_responses` (avaliações com agente atribuído) e `/csat_survey_responses/metrics` (enviadas/respondidas); confirmar o filtro por agente na API do Wootdesk antes de implementar. Se "enviadas" não vier por agente, usar como enviadas as **conversas da pessoa resolvidas no mês** (sem grupos), que é quando o Wootdesk dispara a pesquisa. *(decisão minha)*
- Ligação pessoa ↔ agente do Wootdesk: pelo e-mail de login. Se a API de agentes não trouxer e-mail, usar um campo `wootdeskName` no cadastro.
- O e-mail de login (`ALLOWED_EMAILS`) é o mesmo `email` de `data/mailboxes.json` (ex.: victor@ → Victor); a sessão liga a pessoa ao cadastro por ele.

### Quem é do suporte
- `data/mailboxes.json` ganha um campo novo, `suporte: true`, só nos quatro. O papel `tecnico` continua como está (o painel usa para a fila).

## Cálculo e atualização

- Calculado no servidor, por pessoa, e guardado em memória; refeito quando chega um CSV novo e a cada 10 min para o Wootdesk.
- `GET /api/desempenho` (sessão obrigatória): devolve só os números de quem está logado; 403 se não for do suporte. `GET /auth/me` passa a informar se a pessoa é do suporte, para a barra mostrar ou não o botão.
- Nada de dado de cliente nem texto de chamado sai do servidor nem vai para log.

## Objetivos, não objetivos, anti-objetivos

- **Objetivo**: cada técnico vê, em segundos, onde está em relação às metas e o que fazer hoje.
- **Não objetivos**: valor do variável em R$; tela do gestor/equipe; nota da "Qualidade e rotina"; mudar a pesquisa de satisfação; métricas de quem não é do suporte.
- **Anti-objetivos**: mostrar dado de colega; virar ranking; parecer o cálculo oficial; quebrar a contagem atual do Bom Controle no painel.

## Abordagens consideradas

1. **Cálculo no servidor do painel, por pessoa logada** — escolhida. Mesmo login, mesma identidade, filtro no servidor.
2. Enviar números da equipe e filtrar na tela — descartada: qualquer um veria colegas pelo navegador.
3. Página/app separado — descartada: segundo login e segunda cópia do visual (contra o README do msti-vps).

Fonte do prazo: ler o CSV agendado com a regra de leitura acima (escolhida); pedir ao suporte do Bom Controle aspas/colunas/"últimos N dias" fica como melhoria sem prazo, nada depende disso.

## Deixado para o construtor

- Organização do código (coletor novo × módulos), nomes, componentes React.
- Forma exata de ler o trio inicial do CSV (desde que testado com o CSV real).
- Frequência de recálculo do Wootdesk dentro de 5–15 min.
- Visual das barras dentro da identidade atual.

## Pendências externas

- Criar o agendamento diário para painel@ **depois** de publicada a correção do leitor atual.
- Verificar se a coluna Reaberto é preenchida (comparar com reaberturas conhecidas).
- Formato final da pesquisa de satisfação (formulário × bot).

## Adendo 09/12 — Desempenho da equipe (aprovado pelo usuário)

- **Quem vê:** campo `gestor: true` em `data/mailboxes.json` — rafael@, rodrigo@ e kaue@ (Kauê só faz login: não atende nem abre chamado; entra no cadastro como `apoio`, sem senha, e em `ALLOWED_EMAILS`). Só gestores veem o botão "Desempenho da equipe"; `GET /api/desempenho/equipe` responde 403 para os demais. Técnicos continuam vendo só os próprios números.
- **Tela** (`/painel/equipe`): tabela com uma linha por técnico do suporte e a linha "Equipe" com o total somado (contagens somadas, média de satisfação ponderada pelo nº de avaliações), mesmas metas e faixas. Clicar no nome mostra o detalhe da pessoa no formato do "Meu desempenho", com "Para terminar".
- **Desempenho do próprio gestor:** depois, quando as metas dele forem definidas.
- **Relatório:** o leitor do CSV de prazo procura qualquer assunto `[BomControle]` e escolhe pelo cabeçalho (o agendamento pode ter outro nome, ex.: "Prazo suporte"). O agendamento só envia ao usuário logado (rafael@); um filtro no webmail redireciona uma cópia para painel@.
