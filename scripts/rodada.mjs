#!/usr/bin/env node
/**
 * O registro das rodadas da run-spine: uma linha por rodada, escrita pelo coordenador no
 * fim. É a régua da autonomia: a run-spine passa a poder rodar sozinha num projeto depois
 * de 3 rodadas limpas seguidas nele (veja o plano-qualidade.md no notas-agentes, decisão 9).
 *
 * Limpa = nenhuma falha registrada na rodada, o PR da espinha verde e nenhuma chamada ao
 * usuário no meio. Quem decide é o coordenador, com o motivo na nota quando não for limpa.
 *
 * O rodadas.md fica fora do git, como o falhas.md: cita repositórios privados.
 *
 * Uso:
 *   node scripts/rodada.mjs registrar --repo meu-app --espinha "#12 Exportar relatório" --pr <url> \
 *        --integradas 4 --pendentes 2 --falhas 0 --limpa sim --nota "..."
 *   node scripts/rodada.mjs listar      as rodadas e a sequência de limpas por projeto
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASTA, destinoDoEval, guardar } from './falha.mjs';

export const CAMINHO = process.env.RODADAS_MD ?? destinoDoEval('rodadas') ?? join(PASTA, 'rodadas.md');
export const META = 3;

const CABECALHO = `# Rodadas da run-spine

Escrito pelo coordenador da \`run-spine\` no fim de cada rodada (\`node scripts/rodada.mjs registrar\`).
Mora no repositório privado notas-agentes (ou fora do git): cita repositórios privados. Limpa = nenhuma falha registrada, PR da espinha verde
e nenhuma chamada ao usuário no meio. ${META} limpas seguidas num projeto liberam a run-spine
para rodar sozinha nele.

| Data | Repo | Espinha | PR | Integradas | Pendentes | Falhas | Limpa | Nota |
|---|---|---|---|---|---|---|---|---|
`;

const celula = (t) => String(t ?? '').replace(/\r?\n/g, ' ').replaceAll('|', '\\|').trim();

export function ler(conteudo) {
  return conteudo
    .split(/\r?\n/)
    .filter((l) => /^\|\s*\d{4}-/.test(l))
    .map((l) => {
      const c = l.slice(1, -1).split(/(?<!\\)\|/).map((x) => x.trim().replaceAll('\\|', '|'));
      return { data: c[0], repo: c[1], espinha: c[2], pr: c[3], integradas: Number(c[4]), pendentes: Number(c[5]), falhas: Number(c[6]), limpa: c[7] === 'sim', nota: c[8] };
    });
}

/** Por projeto: quantas rodadas, e quantas limpas seguidas contando da mais recente. */
export function regua(rodadas) {
  const por = new Map();
  for (const r of rodadas) por.set(r.repo, [...(por.get(r.repo) ?? []), r]);
  return Object.fromEntries(
    [...por].map(([repo, rs]) => {
      let seguidas = 0;
      for (const r of [...rs].reverse()) {
        if (!r.limpa) break;
        seguidas++;
      }
      return [repo, { total: rs.length, seguidas, liberada: seguidas >= META, ultima: rs.at(-1) }];
    }),
  );
}

export function lerArquivo() {
  return existsSync(CAMINHO) ? readFileSync(CAMINHO, 'utf8') : '';
}

function opcoes(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
  return o;
}

function registrar(o) {
  for (const c of ['repo', 'espinha', 'pr', 'integradas', 'pendentes', 'falhas', 'limpa']) if (o[c] === undefined) throw new Error(`Falta --${c}.`);
  if (!['sim', 'nao', 'não'].includes(o.limpa)) throw new Error('--limpa é sim ou nao.');
  if (o.limpa === 'sim' && Number(o.falhas) > 0) throw new Error('Rodada com falha registrada não é limpa: use --limpa nao e diga na nota.');
  const conteudo = existsSync(CAMINHO) ? readFileSync(CAMINHO, 'utf8') : CABECALHO;
  const data = o.data ?? new Date().toISOString().slice(0, 10);
  const linha = `| ${[data, o.repo, o.espinha, o.pr, o.integradas, o.pendentes, o.falhas, o.limpa === 'sim' ? 'sim' : 'não', o.nota ?? ''].map(celula).join(' | ')} |`;
  writeFileSync(CAMINHO, conteudo.replace(/\n*$/, '\n') + linha + '\n');
  guardar(CAMINHO, `rodadas: ${o.repo} ${o.espinha}`);
  const r = regua(ler(conteudo + linha))[o.repo];
  console.log(`✓ rodada registrada em ${CAMINHO}`);
  console.log(`  ${o.repo}: ${r.seguidas} de ${META} limpas seguidas${r.liberada ? ' — liberada para rodar sozinha: leve ao usuário' : ''}`);
}

function listar() {
  const rodadas = ler(lerArquivo());
  if (!rodadas.length) return console.log('Nenhuma rodada registrada.');
  for (const [repo, r] of Object.entries(regua(rodadas))) console.log(`${repo}: ${r.total} rodada(s), ${r.seguidas} de ${META} limpas seguidas${r.liberada ? ' (liberada)' : ''}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [comando, ...resto] = process.argv.slice(2);
  try {
    if (comando === 'registrar') registrar(opcoes(resto));
    else if (comando === 'listar') listar();
    else throw new Error('Comandos: registrar, listar. Veja o topo de scripts/rodada.mjs.');
  } catch (erro) {
    console.error(`✗ ${erro.message}`);
    process.exitCode = 1;
  }
}
