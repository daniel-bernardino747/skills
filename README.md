# skills

Minhas agent skills — as que eu uso todo dia, as que estou tentando escrever, e as anotações
sobre as dos outros. O repositório também é o instalador do meu ambiente: um comando põe
tudo no lugar, em todos os agentes que eu uso.

```bash
git clone https://github.com/daniel-bernardino747/skills.git
cd skills && npm install
node scripts/install.mjs
```

Em máquina nova, sem clonar:

```bash
npx github:daniel-bernardino747/skills
```

## Estrutura

| pasta | o que é | instalado? |
|---|---|---|
| [`skills/`](./skills/) | minhas skills estáveis | sim, por padrão |
| [`preview/`](./preview/) | em teste com outras pessoas | sim, por padrão |
| [`lab/`](./lab/) | experimentos e tentativas | não, só com `-s <nome>` |
| [`analysis/`](./analysis/) | notas sobre skills de terceiros | não, não são skills |
| [`docs/adr/`](./docs/adr/) | as decisões e o porquê | — |

Skills de terceiros **não** vivem aqui: elas são declaradas em
[`skills.manifest.json`](./skills.manifest.json) e buscadas no upstream na hora de instalar.
O motivo está no [ADR-0001](./docs/adr/0001-skills-de-terceiros-por-referencia.md).

## Comandos

```bash
node scripts/install.mjs               # skills/ + preview/ + tudo do manifesto
node scripts/install.mjs --mine        # só as minhas (loop de desenvolvimento)
node scripts/install.mjs -s <nome>     # uma específica, inclusive de lab/
node scripts/install.mjs -a claude-code   # sobrescreve os agentes-alvo
node scripts/install.mjs --list        # o que existe, sem instalar
node scripts/install.mjs --dry-run     # os comandos que seriam rodados
node scripts/install.mjs --share       # o comando para os outros instalarem preview/
```

Por baixo é o [CLI `skills`](https://github.com/vercel-labs/skills), que copia cada skill
para `~/.agents/skills/<nome>` e symlinka os diretórios de cada agente para lá.

> **Atenção ao `-a` com um agente só.** Quando há um único diretório-alvo, o CLI troca
> silenciosamente para modo cópia (`add.ts:786`) e a skill vai direto para
> `~/.claude/skills/<nome>`, sem passar pelo canônico. Funciona, mas quebra a fonte única de
> verdade. Com os 5 agentes do manifesto o caminho é symlink.

> **Depois de editar uma skill, reinstale.** A instalação copia os arquivos — sem
> `node scripts/install.mjs --mine`, o agente continua rodando a versão antiga e o teste
> mente para você. Ver [ADR-0002](./docs/adr/0002-instalacao-por-recopia-explicita.md).

### Deriva das convenções

```bash
npm run deriva             # repositórios de ~/Code com docs/agents fora da versão atual
npm run deriva -- --todos  # inclui os que estão em dia
```

As regras de issues, spine, labels, domínio e time moram na skill
[`conventions`](./skills/conventions/SKILL.md); cada repositório guarda só os próprios valores
em `docs/agents/`, com a versão na primeira linha. Ao mudar uma regra a ponto de os
repositórios precisarem acompanhar, suba a versão do tópico na tabela da skill e rode
`npm run deriva` para ver quem ficou para trás. Cada um se atualiza com `/setup-skills`.

### Evals

```bash
npm run eval grilling            # roda as tarefas, julga e grava evals/grilling/resultado.json
npm run eval implement -- --tarefa issue-bloqueada   # uma tarefa, sem gravar
npm run eval implement -- --seco # prepara as fixtures e coleta, sem chamar modelo
```

Cada skill avaliada tem `evals/<skill>/tarefas.json` (tarefas, turnos e rubrica) e uma
`fixture/`, o repositório de mentira onde a tarefa roda. O executor é o Claude Code headless
com o Opus 5.5 e a skill instalada (o script recusa rodar se a instalada diferir da do
repositório); o juiz é o Fable 5.2, um modelo mais forte que o executor, que marca cada
critério com a evidência. Na `implement`, o script roda a suíte em cada commit, para o juiz ver
o vermelho e o verde de verdade. Cada tarefa roda 2 vezes (`--vezes` muda isso numa rodada
avulsa): a nota da tarefa é a média, e o critério que passa numa rodada e falha na outra
aparece como instável, que é sinal de skill ou rubrica ambígua.

No começo e no fim, o script lê o `/usage` do Claude Code e mostra quantos pontos percentuais o
eval consumiu da assinatura (janela de 5h, semana, Fable), e grava isso no resultado. O `/usage`
só dá números inteiros, e conta tudo o que rodou na conta no período, não só o eval.

O `resultado.json` guarda a nota, o juiz, as rodadas e o hash da skill e das tarefas. A CI roda
`npm run eval:conferir` e fica vermelha se a skill ou as tarefas mudaram depois do último eval,
se o resultado veio de outro juiz ou de menos de 2 rodadas, ou se a nota ficou abaixo de 0,9.
Mudou a skill, rode o eval e commite o resultado junto.

### Quadro das espinhas

```bash
npm run quadro    # http://127.0.0.1:4747: uma raia por projeto com perfil da run-spine
```

Cada espinha aberta mostra as sub-issues em colunas (pronta, bloqueada, em andamento, PR
aberto, integrada, fora da rodada), lidas na hora do `gh` e das worktrees. O botão **Rodar
spine** pede confirmação e abre o coordenador no Orca com `/run-spine <n> --max <m>`; fica
desligado quando não há sub-issue pronta ou já há coordenador na espinha. O servidor só
escuta em 127.0.0.1, e o disparo exige o token da página. No topo, **Espera você** junta as
issues `ready-for-human` e `needs-info` de todos os projetos, as que mais destravam primeiro; em
cada projeto, a régua das rodadas limpas seguidas.

### Rodadas da run-spine

```bash
node scripts/rodada.mjs listar   # rodadas por projeto e a sequência de limpas
```

O coordenador da `run-spine` registra cada rodada no fim (`rodada.mjs registrar`). Limpa é: nenhuma
falha registrada, o PR da espinha verde e nenhuma chamada ao usuário no meio. Três limpas seguidas
num projeto liberam a `run-spine` para rodar sozinha nele. O `rodadas.md` mora no `notas-agentes`,
como o `falhas.md`.

### Arquivo de falhas

```bash
node scripts/falha.mjs listar      # contagem por chave; as repetidas são candidatas a regra
node scripts/falha.mjs corrigir --id <n> --como "o que mudou" --link <commit ou PR>
node scripts/falha.mjs promover --chave <chave> --regra "onde virou regra"
node scripts/falha.mjs painel      # gera o falhas.html (fora do git) e abre no navegador
```

A `implement` e a `run-spine` registram sozinhas (`node scripts/falha.mjs registrar ...`)
cada falha objetiva: CI vermelha depois do push, `npm run control` reprovando um fluxo,
review apontando o que um lint pegaria. Cada linha leva uma chave curta e o link da prova.
Na segunda ocorrência da mesma chave, o script avisa, e a decisão de virar regra é minha.
O `falhas.md` cita repositórios e tarefas privados, e este repositório é público: ele mora no
clone do repositório privado `notas-agentes` (`~/Code/notas-agentes`, ou `NOTAS_AGENTES`), onde
cada escrita vira commit e push. Sem esse clone, fica aqui, fora do git. O `npm run deriva` também aponta chaves parecidas e repetidas sem decisão.

## Adicionar uma skill de terceiro

Uma entrada em `skills.manifest.json`:

```json
{ "source": "mattpocock/skills", "skills": ["grilling", "tdd"] }
```

O formato completo está em [`docs/manifest-schema.md`](./docs/manifest-schema.md).

## Escrever uma skill minha

```bash
mkdir -p lab/minha-skill && npx skills init lab/minha-skill
node scripts/install.mjs -s minha-skill    # instala só ela, para testar
git mv lab/minha-skill skills/minha-skill  # quando ganhar confiança
```

`SKILL.md` é escrito **em inglês** — é o modelo que lê, e o `description` casa melhor com o
resto do ecossistema instalado ao lado. README, ADRs e notas de análise ficam em português,
porque o leitor sou eu.

## Compartilhar uma skill para teste

`git mv lab/minha-skill preview/minha-skill`, e depois:

```bash
node scripts/install.mjs --share
```

Ele imprime os comandos prontos, a partir do que existe de fato em `preview/`:

```bash
npx skills add https://github.com/daniel-bernardino747/skills/tree/main/preview -s '*' -g -y
npx skills use https://github.com/daniel-bernardino747/skills/tree/main/preview --skill <nome>
```

O endereço aponta para a **subpasta**, não para a raiz — com isso, o `-l` de quem recebeu o
link mostra só o que está em teste, e o meu `lab/` não aparece. Por que subpasta e não
branch está no [ADR-0005](./docs/adr/0005-preview-por-subpasta-nao-por-branch.md).

## Convenções

- **Atribuição.** Inspiração é livre; texto derivado carrega origem. Skill que nasceu de
  outra leva uma linha no fim do `SKILL.md`: `Derivado de owner/repo@nome (MIT)`.
- **Vocabulário.** Os termos deste repositório estão em [`CONTEXT.md`](./CONTEXT.md).

## Licença

[MIT](./LICENSE).
