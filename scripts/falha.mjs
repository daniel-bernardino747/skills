#!/usr/bin/env node
/**
 * O arquivo de falhas: cada vez que um agente erra de um jeito objetivo (CI vermelha
 * depois do push, control reprovando um fluxo, review apontando o que um lint pegaria),
 * uma linha com uma chave curta e a prova. Quando a mesma chave aparece pela segunda
 * vez, a falha vira candidata a regra numa skill ou no lint, e quem decide é o usuário.
 *
 * O falhas.md fica fora do git (.gitignore): ele cita repositórios e tarefas privados,
 * e este repositório é público.
 *
 * Uso:
 *   node scripts/falha.mjs registrar --repo meu-app --tarefa "#123 Exportar relatório" \
 *        --chave seletor-por-texto --o-que "o control quebrou com o rótulo novo" --prova <url>
 *   node scripts/falha.mjs listar                 contagem por chave, repetidas primeiro
 *   node scripts/falha.mjs promover --chave <c> --regra "onde virou regra"
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CAMINHO = process.env.FALHAS_MD ?? join(REPO_ROOT, 'falhas.md');

const CABECALHO = `# Falhas

Escrito pelas skills (\`implement\`, \`run-spine\`) com \`node scripts/falha.mjs registrar\`.
Fora do git: cita repositórios e tarefas privados. Uma chave que aparece duas vezes vira
candidata a regra; quem decide é o usuário, e a decisão vai para *Promovidas*.

## Ocorrências

| Data | Repo | Tarefa | Chave | O que | Prova |
|---|---|---|---|---|---|

## Promovidas

| Chave | Data | Regra |
|---|---|---|
`;

const CHAVE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Lê as duas tabelas do arquivo. */
export function ler(conteudo) {
  const ocorrencias = [];
  const promovidas = [];
  let secao = null;
  for (const linha of conteudo.split(/\r?\n/)) {
    if (linha.startsWith('## ')) secao = linha.slice(3).trim();
    if (!linha.startsWith('|') || /^\|\s*-/.test(linha) || /^\|\s*(Data|Chave)\s*\|/.test(linha)) continue;
    const c = linha
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((x) => x.trim().replaceAll('\\|', '|'));
    if (secao === 'Ocorrências') {
      ocorrencias.push({ data: c[0], repo: c[1], tarefa: c[2], chave: c[3], oQue: c[4], prova: c[5] });
    }
    if (secao === 'Promovidas') promovidas.push({ chave: c[0], data: c[1], regra: c[2] });
  }
  return { ocorrencias, promovidas };
}

/** As chaves com contagem, das que mais repetem para as que menos. */
export function contar({ ocorrencias, promovidas }) {
  const promovida = new Set(promovidas.map((p) => p.chave));
  const porChave = new Map();
  for (const o of ocorrencias) porChave.set(o.chave, (porChave.get(o.chave) ?? 0) + 1);
  return [...porChave]
    .map(([chave, vezes]) => ({ chave, vezes, promovida: promovida.has(chave) }))
    .sort((a, b) => b.vezes - a.vezes || a.chave.localeCompare(b.chave));
}

function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

/**
 * Duas chaves que provavelmente nomeiam a mesma falha: quase a mesma grafia, ou a
 * maior parte das palavras em comum (`seletor-por-texto` e `seletor-texto-solto`).
 */
export function parecidas(a, b) {
  if (a === b) return false;
  if (distancia(a, b) <= 2) return true;
  const pa = new Set(a.split('-').filter((p) => p.length > 2));
  const pb = new Set(b.split('-').filter((p) => p.length > 2));
  const comuns = [...pa].filter((p) => pb.has(p)).length;
  return comuns > 0 && comuns >= Math.min(pa.size, pb.size) * 0.66;
}

/** Os pares de chaves parecidas entre as já usadas. */
export function paresParecidos(chaves) {
  const pares = [];
  for (let i = 0; i < chaves.length; i++) {
    for (let j = i + 1; j < chaves.length; j++) {
      if (parecidas(chaves[i], chaves[j])) pares.push([chaves[i], chaves[j]]);
    }
  }
  return pares;
}

const celula = (texto) => String(texto ?? '').replace(/\r?\n/g, ' ').replaceAll('|', '\\|').trim();

function lerArquivo() {
  return existsSync(CAMINHO) ? readFileSync(CAMINHO, 'utf8') : CABECALHO;
}

/** Acrescenta uma linha no fim de uma tabela da seção. */
function acrescentar(conteudo, secao, linha) {
  const linhas = conteudo.split(/\r?\n/);
  const inicio = linhas.findIndex((l) => l.trim() === `## ${secao}`);
  if (inicio < 0) throw new Error(`O falhas.md não tem a seção "## ${secao}".`);
  let fim = inicio + 1;
  while (fim < linhas.length && !linhas[fim].startsWith('## ')) fim++;
  let ultimaDaTabela = fim - 1;
  while (ultimaDaTabela > inicio && !linhas[ultimaDaTabela].startsWith('|')) ultimaDaTabela--;
  linhas.splice(ultimaDaTabela + 1, 0, linha);
  return linhas.join('\n');
}

function opcoes(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
  }
  return o;
}

function registrar(o) {
  for (const campo of ['repo', 'tarefa', 'chave', 'o-que', 'prova']) {
    if (!o[campo]) throw new Error(`Falta --${campo}.`);
  }
  if (!CHAVE.test(o.chave) || o.chave.length > 40) {
    throw new Error(`Chave "${o.chave}": use até 40 caracteres em kebab-case, como seletor-por-texto.`);
  }
  const conteudo = lerArquivo();
  const antes = ler(conteudo);
  const usadas = [...new Set(antes.ocorrencias.map((x) => x.chave))];
  const data = new Date().toISOString().slice(0, 10);
  const linha = `| ${[data, o.repo, o.tarefa, o.chave, o['o-que'], o.prova].map(celula).join(' | ')} |`;
  writeFileSync(CAMINHO, acrescentar(conteudo, 'Ocorrências', linha));

  const vezes = antes.ocorrencias.filter((x) => x.chave === o.chave).length + 1;
  const promovida = antes.promovidas.some((p) => p.chave === o.chave);
  console.log(`✓ registrada: ${o.chave} (${vezes}ª vez) em ${CAMINHO}`);
  if (vezes >= 2 && !promovida) {
    console.log(
      `\n⚠ A chave ${o.chave} apareceu ${vezes} vezes. Leve ao usuário: vira regra numa skill ou no lint?` +
        `\n  As ocorrências: node scripts/falha.mjs listar`
    );
  }
  if (vezes >= 2 && promovida) {
    console.log(`\n⚠ ${o.chave} já foi promovida e voltou a acontecer: a regra não está pegando. Leve ao usuário.`);
  }
  const vizinhas = usadas.filter((c) => parecidas(c, o.chave));
  if (vezes === 1 && vizinhas.length) {
    console.log(
      `\nChaves parecidas já usadas: ${vizinhas.join(', ')}.` +
        '\nSe for a mesma falha, troque a chave desta linha no falhas.md pela existente, para a contagem juntar.'
    );
  }
}

function listar() {
  const tabelas = ler(lerArquivo());
  const contagem = contar(tabelas);
  if (contagem.length === 0) return console.log('Nenhuma falha registrada.');
  for (const { chave, vezes, promovida } of contagem) {
    const marca = promovida ? ' (promovida)' : vezes >= 2 ? '  ← candidata a regra' : '';
    console.log(`${String(vezes).padStart(3)}  ${chave}${marca}`);
  }
  const pares = paresParecidos(contagem.map((c) => c.chave));
  if (pares.length) console.log(`\nChaves parecidas: ${pares.map((p) => p.join(' ~ ')).join(', ')}`);
}

function promover(o) {
  if (!o.chave || !o.regra) throw new Error('Use --chave e --regra.');
  const conteudo = lerArquivo();
  const data = new Date().toISOString().slice(0, 10);
  writeFileSync(CAMINHO, acrescentar(conteudo, 'Promovidas', `| ${[o.chave, data, o.regra].map(celula).join(' | ')} |`));
  console.log(`✓ ${o.chave} promovida: ${o.regra}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [comando, ...resto] = process.argv.slice(2);
  try {
    if (comando === 'registrar') registrar(opcoes(resto));
    else if (comando === 'listar') listar();
    else if (comando === 'promover') promover(opcoes(resto));
    else throw new Error('Comandos: registrar, listar, promover. Veja o topo de scripts/falha.mjs.');
  } catch (erro) {
    console.error(`✗ ${erro.message}`);
    process.exitCode = 1;
  }
}
