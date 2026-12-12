#!/usr/bin/env node
/**
 * Aponta os repositórios cujo `docs/agents/` não está na versão atual da skill
 * `conventions`. A versão atual sai da tabela "Topics and current versions" do
 * `skills/conventions/SKILL.md`; a de cada repositório, da primeira linha de cada
 * arquivo (`conventions: <tópico>@v<N>`).
 *
 * Uso:
 *   node scripts/deriva.mjs              varre ~/Code
 *   node scripts/deriva.mjs <pasta>      varre outra pasta
 *   node scripts/deriva.mjs --todos      mostra também os repositórios em dia
 *
 * Sai com 1 se algum repositório estiver fora do formato atual.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAMINHO as FALHAS, contar, ler, paresParecidos } from './falha.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONVENTIONS = join(REPO_ROOT, 'skills', 'conventions', 'SKILL.md');

/** Tópicos sem os quais as skills não funcionam. `triage-labels` só existe com a `triage`. */
const OBRIGATORIOS = ['issue-tracker', 'domain', 'team'];

/** `{ 'issue-tracker': 1, ... }`, lido da tabela de versões da skill. */
export function versoesAtuais(skillMd) {
  const versoes = {};
  for (const m of skillMd.matchAll(/^\|\s*`([a-z-]+)`\s*\|\s*v(\d+)\s*\|/gm)) {
    versoes[m[1]] = Number(m[2]);
  }
  if (Object.keys(versoes).length === 0) {
    throw new Error('Nenhuma versão na tabela "Topics and current versions" da skill conventions.');
  }
  return versoes;
}

/** A versão declarada na primeira linha não vazia, ou `null` se não houver marcador. */
export function versaoDeclarada(conteudo, topico) {
  const primeira = conteudo.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const m = primeira.match(/^conventions:\s*([a-z-]+)@v(\d+)\s*$/);
  if (!m || m[1] !== topico) return null;
  return Number(m[2]);
}

/**
 * Um problema por tópico fora do formato. `arquivos` mapeia `<tópico>.md` ao conteúdo.
 * Arquivos que não são tópicos (ex.: `write-specs.md`) são ignorados.
 */
export function checarRepo(arquivos, atuais) {
  const problemas = [];
  for (const [topico, atual] of Object.entries(atuais)) {
    const conteudo = arquivos[`${topico}.md`];
    if (conteudo === undefined) {
      if (OBRIGATORIOS.includes(topico)) problemas.push({ topico, estado: 'falta' });
      continue;
    }
    const declarada = versaoDeclarada(conteudo, topico);
    if (declarada === null) problemas.push({ topico, estado: 'sem marcador' });
    else if (declarada < atual) problemas.push({ topico, estado: `v${declarada} → v${atual}` });
    else if (declarada > atual) problemas.push({ topico, estado: `v${declarada}, à frente da skill (v${atual})` });
  }
  return problemas;
}

function lerDocsAgents(dir) {
  const arquivos = {};
  for (const nome of readdirSync(dir)) {
    if (nome.endsWith('.md')) arquivos[nome] = readFileSync(join(dir, nome), 'utf8');
  }
  return arquivos;
}

function main(argv) {
  const todos = argv.includes('--todos');
  const raiz = resolve(argv.find((a) => !a.startsWith('-')) ?? join(homedir(), 'Code'));
  const atuais = versoesAtuais(readFileSync(CONVENTIONS, 'utf8'));

  const repos = readdirSync(raiz, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(raiz, e.name, 'docs', 'agents')))
    .map((e) => e.name)
    .sort();

  let foraDoFormato = 0;
  for (const repo of repos) {
    const problemas = checarRepo(lerDocsAgents(join(raiz, repo, 'docs', 'agents')), atuais);
    if (problemas.length === 0) {
      if (todos) console.log(`✓ ${repo}`);
      continue;
    }
    foraDoFormato++;
    console.log(`✗ ${repo}: ${problemas.map((p) => `${p.topico} (${p.estado})`).join(', ')}`);
  }

  const versoes = Object.entries(atuais).map(([t, v]) => `${t}@v${v}`).join(', ');
  console.log(
    `\n${repos.length} repositório(s) com docs/agents em ${raiz}; ${foraDoFormato} fora do formato atual (${versoes}).`
  );
  if (foraDoFormato > 0) console.log('Para atualizar um repositório: rode /setup-skills dentro dele.');

  // As chaves do falhas.md: as parecidas dividem a contagem de uma falha só, e as
  // repetidas esperam a decisão de virar regra. Só avisa: não muda o código de saída.
  if (existsSync(FALHAS)) {
    const contagem = contar(ler(readFileSync(FALHAS, 'utf8')));
    const pares = paresParecidos(contagem.map((c) => c.chave));
    const candidatas = contagem.filter((c) => c.vezes >= 2 && !c.promovida);
    if (pares.length) {
      console.log(`\nChaves parecidas no falhas.md (junte numa só): ${pares.map((p) => p.join(' ~ ')).join(', ')}`);
    }
    if (candidatas.length) {
      console.log(`Falhas repetidas sem decisão: ${candidatas.map((c) => `${c.chave} (${c.vezes}x)`).join(', ')}`);
    }
  }
  return foraDoFormato > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
