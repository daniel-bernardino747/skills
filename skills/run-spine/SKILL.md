---
name: run-spine
description: Implementa em paralelo todas as sub-issues abertas de uma issue-espinha (label `spine`) do repo atual (que precisa ter um perfil da run-spine), cada uma num agente Claude numa worktree do Orca (no máximo N ao mesmo tempo), integrando tudo numa branch `spine/<n>` e abrindo no fim o PR `spine/<n>` → `main` sem fazer o merge. Use quando o usuário digitar `/run-spine <n>`, ou pedir para "rodar a espinha #n", "tocar o build da espinha", "implementar todas as fatias da #n em paralelo".
argument-hint: <número da espinha> [--max 3]
---

# run-spine

Você é o **coordenador** de uma rodada de build. Os agentes nas worktrees escrevem o código; você monta a fila, abre as worktrees, acompanha, integra os PRs na `spine/<n>` e entrega ao usuário um PR pronto para a `main`.

O usuário só é chamado no fim. A exceção é uma decisão de produto que trave **todas** as sub-issues restantes. Qualquer outra dúvida você resolve pela spec e pela issue, ou anota e segue com as outras.

Durante a rodada, o usuário recebe **uma linha por evento** ("integrei #217 (#204)", "abri #207 na worktree", "#206 parado, mandei empurrão"). O relatório completo fica para o fim.

## Argumentos

- `<n>`: número da espinha. Confira que ela tem a label `spine`. Se não tiver, pare e avise.
- `--max N`: quantas worktrees abertas ao mesmo tempo. Padrão 3.

## Perfil do repositório

A skill serve a qualquer repositório que tenha um **perfil da run-spine**: um arquivo do próprio repositório que diz como ele faz deploy, migração e checagens. A skill guarda só o método; o que é de cada repositório mora no perfil.

1. Descubra o repositório: `timeout 60 gh repo view --json nameWithOwner -q .nameWithOwner`.
2. Procure o perfil, nesta ordem:
   - `docs/agents/run-spine.md` no clone atual;
   - se não houver (um repositório público pode guardar o perfil num privado), um `~/Code/*/docs/agents/run-spine*.md` cuja linha `Repo:` ou `Também roda de:` traga o repositório do passo 1.
3. Sem perfil, pare e avise: as checagens de deploy e de migração dependem dele.

Leia o perfil inteiro antes do passo 1 e use-o em tudo o que vem abaixo. Os campos que a skill consulta:

| Campo | Onde a skill usa |
|---|---|
| **Repo** e **Clone** | o `GH_REPO` do monitor e a pasta onde tudo acontece. Se o perfil der um `Clone` diferente da pasta atual, todo comando roda nele |
| **O que a `main` faz** | por que nada seu toca a `main` |
| **Migrações** | a pasta, como gerar e como corrigir colisão entre agentes (passos 5.3 e 6.1) |
| **Quem aplica as migrações em produção** | o relatório final |
| **Checagens no PR** | o passo 5.4 |
| **Suíte completa** | o passo 6.2 |
| **Checagem de deploy** | o passo 6.2 |
| **Antes do merge, fora do código** | o relatório final |
| **Na tela** e **Idioma** | o que conferir além dos testes, quando houver |
| **Nota aos agentes** | a frase que entra no fim da nota do passo 3.3 |
| **Migrações no relatório** | o que dizer sobre migração no relatório final |
| **Regras próprias** | opcional. **Valem no lugar das gerais quando as duas discordam** (base das worktrees, limite de worktrees, banco, o que não pode ser público) |

Em todos os repositórios: worktrees do Orca em `C:/Users/dannk/orca/workspaces/<nome>/issue-<issue>-<slug>`, na branch `daniel-bernardino747/issue-<issue>-<slug>` (o slug é cortado em 40 caracteres). O `start-issue` do `$PROFILE` serve a qualquer repositório: ele usa o clone de onde é chamado.

## Por que as regras abaixo existem

- **A `main` pode fazer deploy em produção** (o perfil diz se faz). Trate todo merge ou commit na `main` como deploy. Por isso nada seu toca a `main`, e um PR de agente que veio com base `main` tem a base trocada antes de qualquer outra coisa. Nunca faça o merge dele.
- **Merge com rebase, nunca squash.** O `/implement` faz commits red-green-refactor, e eles precisam chegar inteiros na história.
- **`Closes #x` não fecha a issue** num merge fora da branch padrão. Você fecha a sub-issue com um comentário.
- **Dois agentes em paralelo tendem a escolher o mesmo próximo número de migração.** Confira isso em todo PR. A correção é a que o campo **Migrações** do perfil diz; com gerador de migração (Drizzle e parecidos), é o agente apagar a dele, rebasear e gerar de novo, nunca renomear o arquivo à mão.
- **A suíte completa pode demorar.** Agente que espera por ela, ou que para pedindo confirmação, não abre o PR: aconteceu em 3 de 7 sub-issues numa rodada real. Por isso a nota do passo 3.3 libera o agente de rodar a suíte inteira, e é você quem a roda na spine.
- **`gh` e `orca` às vezes travam** (um `orca terminal show` ficou mais de 120s parado). Ponha `timeout 60` na frente de todo `gh` e `orca`.
- **No Bash do Windows**, um `cat >` sem heredoc trava esperando stdin, e um comando `orca` dentro de loop pode consumir o stdin do loop. Passe `</dev/null` para os `orca` em loops.

## Falhas

Registre no arquivo de falhas toda falha objetiva da rodada: um PR com a CI vermelha depois do push, o `npm run control` reprovando um fluxo, um conflito de migração entre agentes, ou um review apontando algo que um lint pegaria. Uma linha por ocorrência, com a chave curta que nomeia o tipo da falha:

```bash
node C:/Users/dannk/Code/skills/scripts/falha.mjs registrar --repo <repo> --tarefa "#<issue> <título>" --chave <tipo-da-falha> --o-que "<uma frase>" --prova <link da run, do PR ou do comentário>
```

Antes de inventar uma chave, veja as já usadas com `node C:/Users/dannk/Code/skills/scripts/falha.mjs listar` e reuse a que nomeia a mesma falha. Se o registro avisar que a chave apareceu pela segunda vez, ponha no relatório final: "a falha `<chave>` repetiu, vira regra?". Quem decide é o usuário. Não registre o que é decisão de produto nem falha de infraestrutura passageira (o `gh` travou, a rede caiu).

O registro devolve o número da ocorrência (`registrada #<id>`); guarde-o no arquivo de estado. Quando a falha for corrigida (o agente deu push com a correção, você refez a migração, o PR passou a ficar verde), registre como, com o link do commit ou do PR:

```bash
node C:/Users/dannk/Code/skills/scripts/falha.mjs corrigir --id <id> --como "<o que mudou, numa frase>" --link <commit ou PR>
```

As que ficarem sem correção no fim da rodada vão para o relatório final.

## 1. Levantar o trabalho

```bash
timeout 60 gh issue view <n> --json number,title,body,labels,state
timeout 60 gh issue list --search "parent-issue:<repo>#<n>" --state all --limit 100 \
  --json number,title,state,labels,body
```

- **Fora da rodada:** as fechadas (já entraram na `main`), e as que não são para agente: label `ready-for-human`, `needs-info`, `needs-triage` ou `wontfix`, e spikes já resolvidos. Anote-as para o relatório final; as `ready-for-human` que precisam acontecer antes do merge vão para a seção "Antes do merge".
- **Dependências:** leia a linha `Blocked by: #a, #b` no corpo de cada sub-issue e confira também as dependências nativas (`timeout 60 gh api repos/<repo>/issues/<x>/dependencies/blocked_by --jq '.[].number'`). Junte as duas fontes.
- **Fila:** ordene topologicamente. Uma sub-issue fica **pronta** quando cada bloqueio dela está fechado ou já integrado na `spine/<n>` (o que, nesta rodada, dá no mesmo, porque você fecha a issue ao integrar). Um bloqueio fora da espinha e ainda aberto deixa a issue de fora. Anote isso. Um bloqueio `ready-for-human` dentro da espinha também deixa de fora quem depende dele.
- Se houver ciclo de dependências, deixe as issues do ciclo de fora e anote.
- **Worktrees que já existem:** rode `git worktree list` e procure `orca/workspaces/<nome>/issue-<x>-*` para as sub-issues da fila. Uma rodada anterior, ou o usuário, pode ter deixado agentes rodando. Adote essas worktrees: pegue o handle (passo 3.2), veja o estado (passo 4) e se já há PR, mande a nota do passo 3.3 se o PR ainda não existir, e conte cada uma como vaga ocupada. Não crie uma segunda worktree para a mesma issue.

**Achar PRs por issue.** `gh pr list --search "head:..."` não filtra por prefixo de branch. Liste e filtre no `--jq`:

```bash
timeout 60 gh pr list --state all --limit 30 --json number,headRefName,baseRefName,state,url \
  --jq '.[] | select(.headRefName | test("issue-(204|205|206)-"))'
```

Mostre a fila ao usuário numa tabela curta (issue, título, bloqueada por, ordem) e siga sem esperar resposta.

Guarde o estado da rodada num arquivo no scratchpad (`run-spine-<repo>-<n>.md`): o perfil, a fila, o que está em andamento (issue → worktree → handle → PR), o que foi integrado (com as migrações que cada PR trouxe), as seções de conferência dos PRs (passo 5.2), as dúvidas anotadas. Se o contexto for resumido no meio da rodada, é por esse arquivo que você retoma.

## 2. Branch de integração

```bash
cd <clone>
git fetch origin
git ls-remote --exit-code --heads origin spine/<n> \
  || git push origin origin/main:refs/heads/spine/<n>
```

Se ela já existir, reaproveite. Uma rodada anterior pode ter deixado trabalho integrado nela. Nesse caso, veja com `git log origin/main..origin/spine/<n> --oneline` o que já está lá e tire da fila as issues cujo PR já entrou (`timeout 60 gh pr list --base spine/<n> --state merged`).

## 3. Abrir os agentes, até N por vez

Para cada issue pronta, enquanto houver menos de N worktrees abertas por você:

1. Crie a worktree e o agente (PowerShell, porque `start-issue` é uma função do `$PROFILE`):
   ```powershell
   . $PROFILE; Set-Location <clone>; start-issue <issue>
   ```
   Ela chama `orca worktree create ... --agent claude --prompt "/implement #<issue>" --no-parent --activate`. A worktree nasce de `origin/main`, **não** da `spine/<n>` (a não ser que as regras próprias do perfil digam outra base): o agente não vê o que já foi integrado até rebasear.

2. Pegue o caminho da worktree (`C:/Users/dannk/orca/workspaces/<nome>/issue-<issue>-*`) e o handle do agente:
   ```bash
   timeout 60 orca terminal list --worktree "path:<caminho>" --json </dev/null
   ```
   Escolha o terminal com `agentIdentity == "claude"`. No `orca terminal list`, o seletor `issue:<n>` não funciona; use `path:`. Se o terminal ainda não aparecer, tente de novo em alguns segundos.

3. Mande a nota logo em seguida. O `/implement` abre o PR contra a `main` por padrão, e a nota corrige isso. Preencha a lista do que já está integrado a partir do arquivo de estado, porque a worktree nasceu da `main` (ou da base que o perfil definir) e o agente não sabe disso sozinho. No fim da nota vai a **Nota aos agentes** do perfil, com `<n>` trocado pelo número da espinha.
   ```bash
   timeout 60 orca terminal send --terminal <handle> --enter --text "Abra o PR contra spine/<n> (gh pr create --base spine/<n>), não contra a main. Já está integrado na spine/<n>: #<x> <o que faz>, #<y> <o que faz>; migrações já usadas: <...>. Antes do PR, faça rebase sobre origin/spine/<n> e rode typecheck e os testes. Se a suíte completa demorar, rode só os testes do que mexeu, abra o PR e diga isso no corpo; o coordenador roda a suíte na spine. Não faça merge: o coordenador integra. <Nota aos agentes do perfil> Não pare esperando confirmação: decida pela spec. Se algo te impede de verdade, responda numa linha começando com BLOQUEADO:" </dev/null
   ```
   Na primeira leva, sem nada integrado, troque a frase do que está integrado por "Nada integrado na spine/<n> ainda."

Atualize o arquivo de estado e mande ao usuário uma linha ("abri #<issue> na worktree").

## 4. Acompanhar

**Monitor de PRs.** Carregue a ferramenta `Monitor` (via `ToolSearch` com `select:Monitor`) e rode `scripts/watch-prs.sh` desta skill, com `GH_REPO` do perfil. Ele consulta os PRs a cada 60s e emite uma linha por PR aberto que ainda não tinha visto, e por mudança de estado, de base ou de head (o head muda quando o agente dá push depois de um rebase):

```
GH_REPO=<repo> bash <dir-da-skill>/scripts/watch-prs.sh 60 "204|205|206"
```

- O segundo argumento são os números das issues em andamento. Ao abrir a última leva, troque o filtro só para elas.
- **O Monitor expira em uns 30 min.** A cada notificação de expiração, rearme. O script começa com o estado vazio e descarta os MERGED/CLOSED, então todo PR aberto sai de novo como linha. É de propósito: se ele começasse registrando o estado atual em silêncio, perderia o PR aberto no intervalo entre dois monitores (já aconteceu numa rodada real). Ignore as linhas de PR que você já está tratando.

Cada linha que ele emitir é um evento para tratar (passo 5).

**Terminais.** Use `ScheduleWakeup` de 15 a 20 min para checar os agentes; os PRs ficam com o Monitor. Em cada checagem, veja o estado de cada agente aberto:

```bash
timeout 60 orca terminal show --terminal <handle> --json </dev/null
```

O título diz o estado: começa com `✳` quando o agente está **ocioso** e com um spinner (`◐◑◒◓`) quando está **trabalhando**. O `orca terminal read` costuma devolver só a última linha, então não serve para saber se o agente parou. Use o `read --screen` só para ler o que ele perguntou, depois de saber pelo `show` que está ocioso.

- **Ocioso, e a branch sem upstream ou sem PR:** o agente parou antes do PR, quase sempre esperando a suíte ou uma confirmação. Mande o empurrão: "Não espere a suíte completa nem confirmação. Rebase sobre origin/spine/<n>, rode typecheck e os testes do que mexeu, faça push e abra o PR contra spine/<n> dizendo no corpo o que rodou. Se algo te impede de verdade, responda numa linha começando com BLOQUEADO:". Avise o usuário em uma linha.
- **Linha com `BLOQUEADO:`, ou pergunta:** se a resposta está na spec da espinha (`docs/*-spec.md`), na issue, no `CONTEXT.md` ou num ADR, responda com `timeout 60 orca terminal send --terminal <handle> --enter --text "..."`.
- **Decisão de produto:** anote no arquivo de estado e deixe esse agente parado. Siga com os outros. Só chame o usuário se essa decisão travar todas as sub-issues restantes.
- **Agente quebrado ou que saiu sem PR:** veja o que sobrou na worktree e mande ele retomar. Se não der, anote como pendente, feche a worktree e libere a vaga.

Não use `sleep` no foreground.

## 5. Integrar cada PR

Quando um PR de uma branch `<usuário>/issue-<x>-*` aparecer ou mudar:

1. **Base.** Se a base for `main`, troque antes de tudo:
   `timeout 60 gh pr edit <pr> --base spine/<n>`.
2. **Ler o corpo do PR** (`timeout 60 gh pr view <pr> --json body --jq .body`). Os agentes deixam seções como "A conferir", "Decisões para conferir", "Para as próximas issues" e "Fica de fora".
   - **"Para as próximas issues":** se a issue citada tem agente aberto, repasse a ele pelo `orca terminal send`. Se ela ainda não abriu, guarde no arquivo de estado e inclua na nota do passo 3.3 quando abrir.
   - **As outras seções** vão para o arquivo de estado, e de lá para o corpo do PR final e para o relatório.
   - Se o corpo diz que o agente rodou só parte dos testes, tudo bem: a suíte completa roda na spine no passo 6.
3. **Migrações.** Compare as migrações novas do PR com as que já estão na `spine/<n>` (`git ls-tree --name-only origin/spine/<n> <pasta de migrações do perfil>`). Número repetido, ou o que o perfil chama de colisão (um `_journal.json` que não parte do da spine, por exemplo): peça ao agente para refazer como o perfil diz e rebasear.
4. **Checagens.** `timeout 600 gh pr checks <pr> --watch` quando o perfil tiver checagens no PR. Sem outras checagens, confira localmente: na própria worktree do agente ou numa temporária, com a branch do PR rebaseada sobre `origin/spine/<n>`, rode `npm run typecheck` e os testes do que o PR mexeu.
5. **Ordem com PRs abertos ao mesmo tempo.** Faça o merge de um por vez. Depois do primeiro, o segundo quase sempre fica em conflito com a `spine/<n>`. Peça ao agente dele, mesmo que esteja ocioso (ele responde): "A spine/<n> andou com o #<pr>. Faça rebase sobre origin/spine/<n>, resolva os conflitos, rode typecheck e os testes do que mexeu, e dê push --force-with-lease no mesmo PR." Espere o monitor mostrar o head mudando antes de seguir. Se o agente já tiver sido fechado, resolva você numa worktree temporária com a skill `resolving-merge-conflicts`.
6. **Merge.**
   ```bash
   timeout 60 gh pr view <pr> --json baseRefName,mergeable
   timeout 120 gh pr merge <pr> --rebase --delete-branch
   ```
   Confira antes que a base é `spine/<n>`. Se não for, não faça o merge.
7. **Fechar a sub-issue** (o `Closes` não dispara fora da `main`):
   ```bash
   timeout 60 gh issue close <x> --comment "Integrada na spine/<n> pelo #<pr>. Entra na main com o PR da espinha #<n>."
   ```
8. **Fechar a worktree e liberar a vaga.** Aqui o seletor `issue:<x>` funciona:
   ```bash
   timeout 60 orca terminal close --worktree "issue:<x>" --all </dev/null
   timeout 60 orca worktree rm --worktree "issue:<x>" --force </dev/null
   ```
   Depois de fechar os terminais, o `worktree rm` às vezes responde `selector_not_found`, porque o Orca já soltou a worktree. Isso não é erro, mas a pasta fica no disco. Confira com `git worktree list`. Se ela ainda estiver lá, rode `git worktree remove --force <caminho>`. No Windows, isso pode dar `Permission denied` e deixar a pasta vazia; então rode `rm -rf <caminho>` e `git worktree prune`.
9. **Reabrir a fila.** Recalcule quais issues ficaram prontas, já que esta pode ter destravado outras, e abra a próxima (passo 3). Avise os agentes ainda abertos que a `spine/<n>` andou e que devem rebasear antes do PR. Se mudou a leva, rearme o monitor com o filtro novo.

Atualize o arquivo de estado a cada integração e mande ao usuário uma linha ("integrei #<pr> (#<x>)").

## 6. Fechar a rodada

Quando a fila estiver vazia e não houver worktree aberta:

1. **Atualizar com a `main`.** Numa worktree temporária da `spine/<n>`:
   ```bash
   git fetch origin
   git worktree add <scratchpad>/spine-<n> origin/spine/<n> -B spine/<n>
   cd <scratchpad>/spine-<n>
   git rebase origin/main     # ou merge, se o rebase reescrever commits já integrados de forma confusa
   npm ci && npm run typecheck
   ```
   Se a `main` trouxe migração nova, o rebase pode colidir no número: refaça as migrações da spine em cima das da `main` como o perfil diz, num commit seu na spine.
2. **Suíte completa em background.** Rode a **Suíte completa** do perfil com `run_in_background` e, enquanto isso, faça a **Checagem de deploy** do perfil. Leia cada migração nova da espinha e aponte no relatório o que não for só acrescentar (`DROP`, `ALTER ... TYPE`, `NOT NULL` sem default em tabela com dados, renomear). Migração pendente na produção vira item **obrigatório antes do merge**: não aplique você, é ação na produção.

   Se houver script de lint no `package.json`, rode também. Se algo falhar, corrija na `spine/<n>` (nunca na `main`) ou devolva para um agente.
3. **Push** quando a suíte passar: `git push --force-with-lease origin spine/<n>`.
4. **Abrir o PR** `spine/<n>` → `main`:
   ```bash
   timeout 60 gh pr create --base main --head spine/<n> --title "<título da espinha>" --body-file <arquivo>
   ```
   O corpo leva `Part of #<n>`, a lista das sub-issues integradas com o PR de cada uma, as que ficaram de fora e por quê, as migrações novas, o que precisa acontecer antes do merge, e as seções "A conferir", "Decisões para conferir" e "Fica de fora" que os agentes deixaram nos PRs. Escreva o arquivo com heredoc.
5. **Não faça o merge.** Ele é do usuário, porque dispara o deploy.
6. Remova a worktree temporária. Se der `Permission denied`, use `rm -rf` e `git worktree prune`.
7. **Registre a rodada.** É a régua da autonomia: 3 rodadas limpas seguidas num projeto liberam a run-spine para rodar sozinha nele. Limpa é: nenhuma falha registrada nesta rodada (conte pelo arquivo de estado), o PR da espinha com a CI verde e nenhuma chamada ao usuário no meio. Na dúvida, não é limpa, e o motivo vai na nota.
   ```bash
   node C:/Users/dannk/Code/skills/scripts/rodada.mjs registrar --repo <nome curto do repo> --espinha "#<n> <título>" --pr <url do PR da espinha> --integradas <x> --pendentes <y> --falhas <z> --limpa sim|nao --nota "<uma frase>"
   ```
   O que o script responder sobre a sequência de limpas vai para o relatório.

## Relatório final ao usuário

Curto, em português:

- Link do PR `spine/<n>` → `main`.
- **Entrou:** cada sub-issue com o PR dela.
- **Ficou pendente:** sub-issues fora da rodada, agentes travados, decisões de produto anotadas.
- **Para conferir:** o que os agentes deixaram em "A conferir", "Decisões para conferir" e "Fica de fora".
- **Migrações:** o que o campo **Migrações no relatório** do perfil pede.
- **Antes do merge, fora do código:** o que o campo do perfil manda conferir e as sub-issues `ready-for-human` da espinha que precisam vir antes. Tire isso do diff e das issues, sem chutar.
- **Deploy:** o resultado das checagens de deploy do perfil.
- **Rodada:** limpa ou não (e por quê), e quantas limpas seguidas o projeto tem.
- Lembrete: marcar **Build** no checklist da espinha só depois do merge na `main`. Você não marca.

## Regras

- Nunca mais de N worktrees abertas por você ao mesmo tempo.
- Nunca commit, push ou merge na `main`. Os únicos pushes seus são na `spine/<n>`.
- Merge sempre `--rebase`, sempre com base `spine/<n>` conferida, um PR por vez.
- Nunca aplique migração nem faça deploy em produção.
- Não chamar o usuário no meio, a não ser por uma decisão de produto que trave todas as sub-issues restantes. Fora isso, uma linha por evento.
- `timeout 60` em todo `gh` e `orca`. No Bash: heredoc para escrever arquivos e `</dev/null` nos `orca` dentro de loops.
