# Metas da Coordenação — design

## Por quê

O guia "MSTI_Metas_Coordenador.pdf" define o variável do coordenador (Rafael): **50% fatia da equipe** (média do variável conquistado pelas pessoas do Suporte) e **4 entregas de 12,5%** (relatório mensal, treinamentos da equipe, prazo de implantação, backlog reduzido). O Rafael precisa ver, a qualquer hora, onde está; os sócios (Rodrigo e Kauê) precisam conferir e marcar as entregas — "ninguém mede o próprio bônus".

Continua sendo um **termômetro**: tudo em %, **sem R$**, e a tela avisa que é estimativa, não o cálculo oficial.

## Decisões do usuário

- Fatia da equipe: **estimativa em %** do variável de cada técnico, pelas regras do guia do suporte (opção A).
- A tela de cada técnico **não muda** (sem nota geral). A estimativa por pessoa aparece só para gestores (tela da equipe) e na tela do Rafael.
- Entregas: marcadas por **Rodrigo e Kauê** (sócios) e pelo **financeiro**, que ajuda no acompanhamento das metas; o Rafael só vê.
- Backlog: chamado **antigo** = aberto há **mais de 7 dias corridos**; comparar com o fim do mês anterior; "diminuiu = ok" até a meta ser fixada em fevereiro.
- Sem R$ em nenhuma tela.

## 1. Estimativa do variável de cada técnico

Pilares e pesos do guia do suporte; cada pilar paga pela faixa do resultado ÷ meta (a mesma de `situation()`):

| Situação | abaixo (< 70%) | atenção (70–89%) | quase (90–99%) | atingida (≥ 100%) |
|---|---|---|---|---|
| Pilar paga | 0% | 50% | 75% | 100% |

| Pilar (peso) | Como entra |
|---|---|
| Chamados (35%) | pior situação entre **prazo** (≥ 85%) e **reabertura** (≤ 10%) |
| Satisfação (30%) | pior situação entre **notas 4–5** (≥ 85%) e **respondidas** (≥ 20%) |
| Atendimento (25%) | situação da **1ª resposta** (≥ 90%); **0** se a média de satisfação < 4,0 com 5 notas ou mais (trava de qualidade) |
| Qualidade e rotina (10%) | **cheia (100%)**, marcada "aguardando avaliação do gestor" |

- **Poucos casos** (< 5 no mês) numa medida: ela não pesa no "pior entre"; se o pilar inteiro ficar sem medida com casos suficientes, ele conta **cheio** e é marcado "poucos casos". *(decisão minha: não punir mês com pouco movimento)*
- **Fonte indisponível** (Wootdesk fora do ar, CSV ainda não chegou): a estimativa da pessoa mostra "sem dados agora" — não chuta.
- Estimativa = Σ peso × pagamento do pilar, de 0 a 100%.
- **Fatia da equipe** = média simples das estimativas das pessoas do suporte (`suporte: true`) que têm estimativa.

Na tela da equipe, nova coluna "Variável (estim.)" por pessoa e na linha Equipe (média). No detalhe da pessoa, uma linha por pilar com o % pago.

## 2. Papéis

Novos campos em `data/mailboxes.json` (zod, default `false`):
- `coordenador: true` — Rafael. Vê o botão **"Minhas metas"** (`/painel/coordenacao`).
- `socio: true` — Rodrigo, Kauê e financeiro. Veem a tela da coordenação e **marcam** as entregas. O financeiro também tem `gestor: true`, para ver "Desempenho da equipe".
- *Até a entrega do projeto (16/12/2026), o Rafael fica com `socio: true` e `coordenador: false`, para ver o mesmo que os sócios; depois volta a `coordenador: true`.*

`GET /api/desempenho/coordenacao?mes=AAAA-MM` → coordenador ou sócio; demais 403. `PUT /api/desempenho/coordenacao/entregas` → **só sócio** (o coordenador recebe 403 mesmo sendo gestor). `/auth/me` passa a devolver `coordenador` e `socio`. Na barra do topo, a mesma página aparece como **"Minhas metas"** para o coordenador e **"Coordenação"** para os sócios.

## 3. A tela "Minhas metas" (coordenador e sócios)

```
Metas da coordenação · dezembro                               [Ver novembro]
Total            vale 100% · até agora 51,7%
████████████░░░░░░░░░░
Fatia da equipe  vale 50% · até agora 39,2%  (média do time 78,4%)
█████████████████░░░░░
Entregas         vale 50% · até agora 12,5%  (1 de 4 cumpridas)
█████░░░░░░░░░░░░░░░░░
Relatório mensal (12,5%)     ✔ cumprida · Rodrigo, 05/01
Treinamentos (12,5%)         pendente
Implantação (12,5%)          ✘ não cumprida · "cliente X atrasou por falta de certificado"
Backlog (12,5%)              pendente · 14 antigos agora (eram 19 no fim de novembro)
Estimativa, não é o cálculo oficial. As entregas são conferidas pelos sócios.
```

- Estimativa do coordenador = 50% × fatia da equipe + 12,5% × entregas **cumpridas**.
- Cada parte mostra quanto **vale** e quanto já foi conquistado **até agora**, com uma barra. "Até agora" da fatia da equipe = estimativa − entregas cumpridas, para a soma das partes bater com o total.
- **Meses:** mês atual e o anterior (a apuração é feita no começo do mês seguinte). Meses mais antigos não aparecem. *(decisão minha)*
- Para o sócio, cada entrega tem 3 botões (cumprida / não cumprida / pendente) e uma observação opcional (até 200 caracteres). Salvar grava quem marcou e quando. Só mês atual e anterior podem ser marcados.
- Para o coordenador, a mesma tela sem os botões.

## 4. Backlog

- A cada leitura do quadro (`onBoard`), contar os chamados **não fechados** (fora de `closedStages`) com `openedAt` há **mais de 7 dias corridos**, excluindo os que se sabe serem projeto (tipo conhecido pelo CSV do mês ou carry-over). O quadro não traz o tipo: projeto aberto há mais de ~2 meses entra na conta; o sócio confere antes de marcar.
- Guardar por mês o **último** valor lido (`{ count, at }`). Linha mostra "N antigos agora (eram M no fim de <mês anterior>)"; sem valor do mês anterior: "sem dado do mês anterior".
- **Janeiro:** "mês de ajuste" ao lado (meta fixada em fevereiro). Primeiro valor de fim de mês disponível: dezembro/2026.

## 5. Guardar o mês que fecha

Os dados de chamados e Wootdesk só cobrem o mês corrente. Para o sócio apurar o mês anterior, a cada refresh o painel grava a estimativa de cada técnico e a fatia da equipe do mês corrente; o último valor gravado de um mês é o valor final dele. (O CSV chega 1× por dia, então o fim do mês reflete o último CSV recebido — aceitável para estimativa.)

Arquivo único `data/painel/coordenacao.json`, escrita atômica (tmp + rename), como os demais:
```json
{ "meses": { "2026-12": {
    "equipe": { "media": 78, "pessoas": { "Victor": 85 }, "at": "…" },
    "backlog": { "count": 14, "at": "…" },
    "entregas": { "relatorio": { "status": "cumprida", "obs": "", "by": "rodrigo@…", "at": "…" } } } } }
```
Entregas: `relatorio`, `treinamentos`, `implantacao`, `backlog`. Status: `cumprida` | `nao_cumprida` | `pendente` (default).

## Fora do escopo

R$ em qualquer tela; nota da "Qualidade e rotina"; meta numérica do backlog (só em fevereiro); prazo de implantação automático; volume de chamados por dia; mudar a tela dos técnicos.

## Deixado para o construtor

Nomes internos, layout fino (seguir `.perf*`/`.team*`), validação do PUT (zod: mês no formato e dentro de atual/anterior, entrega e status conhecidos, obs ≤ 200), logs estruturados das marcações (quem, entrega, status — sem a observação).
