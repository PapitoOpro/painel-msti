# Fechamento ao financeiro — tabela por meta e pré-visualização — desenho

Data: 11/12/2026 · Status: aprovado pelo usuário

## Intenção
O e-mail do fechamento leva hoje só o % do variável de cada técnico e a média. O usuário quer que leve também **a tabela por meta** da equipe (a mesma visão de "Desempenho da equipe") e que o sócio **veja o e-mail antes de enviar**.

## O que muda
1. **Guardar o detalhe por meta.** No ponto em que o painel já grava a média do mês (`recordTeam`, a cada leitura), passa a gravar também, por técnico e por meta (prazo, reabertura, primeiraResposta, satisfacao, respondidas): `value`, `situation`, `fewCases`. O último valor do mês fica como final (mesma regra de hoje). Meses gravados antes disto não têm o detalhe.
2. **E-mail.** A tabela "Equipe de suporte" vira "Equipe de suporte por meta": uma linha por pessoa; colunas No prazo, Reabertura, 1ª resposta, Satisfação, Respondidas, Variável; linha final "Média da equipe" (só a coluna Variável). Célula: `91% ✔` / `88% quase lá` / `70% atenção` / `50% abaixo`; `poucos casos` quando fewCases; `sem dados` quando sem valor. Sem R$. Versão texto: uma linha por pessoa com as mesmas informações. Mês sem detalhe guardado: e-mail como hoje + nota "O detalhe por meta não foi guardado para este mês."
3. **Pré-visualização.** "Enviar ao financeiro" busca a prévia no servidor e mostra, dentro do cartão, para quem vai (e cópia), o assunto e o e-mail como vai chegar, com **Confirmar envio** e **Cancelar**. Prévia e envio usam a mesma montagem no servidor. Reenvio: em vez do `confirm()` do navegador, a prévia mostra "Já enviado por X em dd/mm hh:mm; confirmar envia de novo."

## Regras que continuam
Só sócio, só mês anterior, bloqueia com entrega pendente ou sem média guardada; conteúdo (nomes, %, observações) nunca em log; nomes/observações escapados no HTML.

## Abordagens
- **Guardar o detalhe por meta a cada leitura (escolhida).**
- Recalcular o mês fechado na hora do envio: impossível; o CSV de prazo e os dados do Wootdesk são do mês corrente.
