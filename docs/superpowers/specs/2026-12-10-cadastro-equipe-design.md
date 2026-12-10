# Cadastro da equipe pelo painel — design

## Por quê

Hoje, incluir ou tirar alguém do painel exige o Rafael na VPS: editar `ALLOWED_EMAILS` no `.env` (e reiniciar) e o `data/mailboxes.json` (funções e senha da caixa). O objetivo é o painel ser **autônomo**: a MSTI mantém a equipe pela tela, sem SSH, mesmo que o Rafael saia da empresa.

## Decisões do usuário

- Abordagem **A**: `painel@mstiautomacao.com.br` é o administrador **fixo**, definido no servidor; a tela não consegue removê-lo. Ele cadastra, remove e muda funções.
- Entrega **antes de 16/12**.

## Objetivos

- Tela "Cadastro" (`/painel/cadastro`), visível só para o administrador.
- Incluir pessoa: e-mail, nome (como o Bom Controle escreve), tipo (técnico / apoio), funções (suporte, gestor, coordenador, sócio), nome no Wootdesk (opcional), senha da caixa (opcional).
- Editar qualquer campo; remover pessoa.
- Quem está no cadastro **pode entrar** (painel e ferramentas). Quem é removido perde o acesso **na hora**, inclusive com sessão aberta.

## Não objetivos

- Administrador por pessoa (opção B), histórico de alterações visível na tela, troca do administrador pela tela.
- Resolver a dependência do relatório do Bom Controle agendado para `rafael@` (fica registrada como pendência).

## Anti-objetivos

- A senha da caixa **nunca** volta para o navegador nem aparece em log. A tela mostra só "senha cadastrada / sem senha"; deixar o campo vazio ao editar mantém a senha atual.
- Um erro na tela não pode corromper o arquivo e derrubar o painel.

## Como fica (calls do Claude, salvo onde indicado)

**Servidor**
- `ADMIN_EMAILS` no `.env` (padrão `painel@mstiautomacao.com.br`, só do domínio da empresa). Substitui `ALLOWED_EMAILS`, que deixa de ser lido.
- Pode entrar = administradores ∪ e-mails do `mailboxes.json`, lido a cada pedido (como já acontece com as funções). `/auth/me` ganha `admin: boolean`.
- Rotas, todas com sessão e `403` para quem não é administrador:
  - `GET /api/cadastro` → lista sem `pass`, com `temSenha: boolean`.
  - `POST /api/cadastro` → inclui (e-mail único, `@mstiautomacao.com.br`, não pode ser um administrador).
  - `PUT /api/cadastro/:email` → altera; `pass` ausente/vazio mantém a atual; `limparSenha: true` apaga.
  - `DELETE /api/cadastro/:email` → remove.
- Gravação: valida com o mesmo schema zod do `loadMailboxes`, grava em arquivo temporário e renomeia (atômico); antes, copia o atual para `mailboxes.json.bak`. Um mutex simples em memória evita duas gravações ao mesmo tempo.
- Log estruturado de cada alteração: quem, ação, e-mail alvo, campos alterados (nunca a senha).

**Tela**
- Link "Cadastro" na barra superior só para `admin`.
- Tabela: nome, e-mail, tipo, funções (marcadores), senha cadastrada sim/não, botões Editar / Remover (remover pede confirmação).
- Formulário único para incluir/editar, com textos curtos explicando cada função (ex.: "Sócio — vê Coordenação e marca as entregas").

**Migração (no deploy)**
- Comparar `ALLOWED_EMAILS` atual com o `mailboxes.json` da VPS; quem estiver só no `.env` entra no arquivo como `apoio` sem funções; backup `mailboxes.json.bak-20261210c`. Depois remover `ALLOWED_EMAILS` e incluir `ADMIN_EMAILS` no `.env`.

## Abordagens consideradas

- **A (escolhida):** administrador fixo no servidor + tela que controla acesso e funções. Nunca perde o acesso; uma permissão só.
- B: A + marca de administrador por pessoa. Mais flexível, mais uma permissão a conferir; o `painel@` já garante a continuidade.
- C: editor de texto do arquivo. Rápido de fazer, mas um erro de digitação derruba o painel.

## Fica para quem implementa

- Layout fino da tela (segue os tokens atuais do painel).
- Testes: auth (pode entrar = admin ∪ arquivo; removido perde sessão), rotas (403, senha nunca na resposta, vazio mantém), gravação atômica; tela (lista, inclui, edita, remove).
