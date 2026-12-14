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
 *   node scripts/falha.mjs corrigir --id <n> --como "o que mudou" --link <commit ou PR>
 *   node scripts/falha.mjs corrigir --id <n> --link <commit> --atualizar   troca o link da correção
 *   node scripts/falha.mjs promover --chave <c> --regra "onde virou regra"
 *   node scripts/falha.mjs painel [--sem-abrir]  gera o falhas.html (fora do git) e abre
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Agentes rodando dentro de um eval (as fixtures e o sandbox têm o marcador `.eval-sandbox`
 * na raiz) não escrevem no falhas.md de verdade: vai para um arquivo temporário.
 */
export function destinoDoEval(nome = 'falhas', pasta = process.cwd()) {
  for (let p = resolve(pasta); ; p = dirname(p)) {
    if (existsSync(join(p, '.eval-sandbox'))) return join(tmpdir(), `${nome}-eval-${basename(p)}.md`);
    if (existsSync(join(p, '.git')) || dirname(p) === p) return null;
  }
}

/**
 * Onde os registros moram: no clone do repositório privado notas-agentes, quando ele existe
 * (backup e histórico pelo git), senão aqui, fora do git. Cada escrita lá vira commit e push.
 */
export const NOTAS = resolve(process.env.NOTAS_AGENTES ?? join(homedir(), 'Code', 'notas-agentes'));
export const PASTA = existsSync(join(NOTAS, '.git')) ? NOTAS : REPO_ROOT;

/** Commit e push do arquivo, se ele mora no notas-agentes. Falha de rede não para o registro. */
export function guardar(arquivo, mensagem) {
  if (!resolve(arquivo).startsWith(NOTAS + (process.platform === 'win32' ? '\\' : '/'))) return;
  const git = (...args) => execFileSync('git', ['-C', NOTAS, ...args], { stdio: 'ignore', timeout: 30_000 });
  try {
    git('add', '--', arquivo);
    git('commit', '-q', '-m', mensagem, '--', arquivo);
  } catch {
    return;
  }
  try {
    git('push', '-q', 'origin', 'HEAD');
  } catch {
    console.log('  (commit feito no notas-agentes; o push falhou e vai junto no próximo)');
  }
}

export { REPO_ROOT };
export const CAMINHO = process.env.FALHAS_MD ?? destinoDoEval() ?? join(PASTA, 'falhas.md');
export const CAMINHO_HTML = process.env.FALHAS_HTML ?? join(PASTA, 'falhas.html');

const CABECALHO = `# Falhas

Escrito pelas skills (\`implement\`, \`run-spine\`) com \`node scripts/falha.mjs registrar\`.
Mora no repositório privado notas-agentes (ou fora do git): cita repositórios e tarefas privados. Uma chave que aparece duas vezes vira
candidata a regra; quem decide é o usuário, e a decisão vai para *Promovidas*.

## Ocorrências

| # | Data | Repo | Tarefa | Chave | O que | Prova |
|---|---|---|---|---|---|---|

## Correções

| # | Data | Como | Link |
|---|---|---|---|

## Promovidas

| Chave | Data | Regra |
|---|---|---|
`;

const CHAVE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Lê as tabelas do arquivo. O `#` da correção aponta para o `#` da ocorrência. */
export function ler(conteudo) {
  const ocorrencias = [];
  const correcoes = [];
  const promovidas = [];
  let secao = null;
  for (const linha of conteudo.split(/\r?\n/)) {
    if (linha.startsWith('## ')) secao = linha.slice(3).trim();
    if (!linha.startsWith('|') || /^\|\s*-/.test(linha) || /^\|\s*(#|Data|Chave)\s*\|/.test(linha)) continue;
    const c = linha
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((x) => x.trim().replaceAll('\\|', '|'));
    if (secao === 'Ocorrências') {
      ocorrencias.push({ id: Number(c[0]), data: c[1], repo: c[2], tarefa: c[3], chave: c[4], oQue: c[5], prova: c[6] });
    }
    if (secao === 'Correções') correcoes.push({ id: Number(c[0]), data: c[1], como: c[2], link: c[3] });
    if (secao === 'Promovidas') promovidas.push({ chave: c[0], data: c[1], regra: c[2] });
  }
  return { ocorrencias, correcoes, promovidas };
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
    if (!argv[i].startsWith('--')) continue;
    o[argv[i].slice(2)] = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? '' : argv[++i];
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
  const data = o.data ?? new Date().toISOString().slice(0, 10);
  const id = Math.max(0, ...antes.ocorrencias.map((x) => x.id || 0)) + 1;
  const linha = `| ${[id, data, o.repo, o.tarefa, o.chave, o['o-que'], o.prova].map(celula).join(' | ')} |`;
  writeFileSync(CAMINHO, acrescentar(conteudo, 'Ocorrências', linha));
  guardar(CAMINHO, `falhas: #${id} ${o.repo} ${o.chave}`);

  const vezes = antes.ocorrencias.filter((x) => x.chave === o.chave).length + 1;
  const promovida = antes.promovidas.some((p) => p.chave === o.chave);
  console.log(`✓ registrada #${id}: ${o.chave} (${vezes}ª vez) em ${CAMINHO}`);
  console.log(`  Quando corrigir: node scripts/falha.mjs corrigir --id ${id} --como "<o que mudou>" --link <commit ou PR>`);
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

function corrigir(o) {
  const conteudo = lerArquivo();
  const { ocorrencias, correcoes } = ler(conteudo);
  const id = Number(o.id);
  const alvo = ocorrencias.find((x) => x.id === id);
  if (!alvo) throw new Error(`Não há ocorrência #${o.id}. Veja os números no falhas.md.`);
  if (o.atualizar !== undefined) {
    if (!o.link) throw new Error('Use --link com --atualizar.');
    const linhas = conteudo.split(/\r?\n/);
    let secao = null;
    let idx = -1;
    linhas.forEach((l, i) => {
      if (l.startsWith('## ')) secao = l.slice(3).trim();
      if (secao === 'Correções' && new RegExp(`^\\|\\s*${id}\\s*\\|`).test(l)) idx = i;
    });
    if (idx < 0) throw new Error(`A #${id} ainda não tem correção: use --como e --link sem --atualizar.`);
    const c = ler(`## Correções\n${linhas[idx]}`).correcoes[0];
    linhas[idx] = `| ${[id, c.data, o.como ?? c.como, o.link].map(celula).join(' | ')} |`;
    writeFileSync(CAMINHO, linhas.join('\n'));
    guardar(CAMINHO, `falhas: link da correção da #${id}`);
    return console.log(`✓ #${id}: link da correção agora é ${o.link}`);
  }
  if (!o.id || !o.como || !o.link) throw new Error('Use --id, --como e --link.');
  if (correcoes.some((x) => x.id === id)) console.log(`(a #${id} já tinha correção; esta entra junto)`);
  const data = o.data ?? new Date().toISOString().slice(0, 10);
  writeFileSync(CAMINHO, acrescentar(conteudo, 'Correções', `| ${[id, data, o.como, o.link].map(celula).join(' | ')} |`));
  guardar(CAMINHO, `falhas: #${id} corrigida`);
  console.log(`✓ #${id} (${alvo.chave}) corrigida: ${o.como}`);
}

function promover(o) {
  if (!o.chave || !o.regra) throw new Error('Use --chave e --regra.');
  const conteudo = lerArquivo();
  const data = new Date().toISOString().slice(0, 10);
  writeFileSync(CAMINHO, acrescentar(conteudo, 'Promovidas', `| ${[o.chave, data, o.regra].map(celula).join(' | ')} |`));
  guardar(CAMINHO, `falhas: ${o.chave} promovida`);
  console.log(`✓ ${o.chave} promovida: ${o.regra}`);
}

const esc = (t) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const link = (url, texto) =>
  /^https?:\/\//.test(url ?? '') ? `<a href="${esc(url)}" target="_blank" rel="noreferrer">${esc(texto)}</a>` : esc(url);

/** O painel: um HTML só, sem dependências, a partir das tabelas do falhas.md. */
export function gerarPainel({ ocorrencias, correcoes, promovidas }, agora = new Date()) {
  const regraDe = new Map(promovidas.map((p) => [p.chave, p]));
  const contagem = contar({ ocorrencias, promovidas });
  const vezesDe = new Map(contagem.map((c) => [c.chave, c.vezes]));
  const corrDe = new Map();
  for (const c of correcoes) corrDe.set(c.id, [...(corrDe.get(c.id) ?? []), c]);
  const voltou = (o) => {
    const p = regraDe.get(o.chave);
    return p && o.data > p.data;
  };

  const abertas = ocorrencias.filter((o) => !corrDe.has(o.id)).length;
  const semCommit = ocorrencias.filter((o) => corrDe.has(o.id) && !corrDe.get(o.id).some((c) => /^https?:\/\//.test(c.link))).length;
  const candidatas = contagem.filter((c) => c.vezes >= 2 && !c.promovida);
  const voltaram = [...new Set(ocorrencias.filter(voltou).map((o) => o.chave))];
  const repos = [...new Set(ocorrencias.map((o) => o.repo))].sort();

  const decisao = [
    ...candidatas.map((c) => `<li><code>${esc(c.chave)}</code> apareceu ${c.vezes} vezes: vira regra numa skill ou no lint?</li>`),
    ...voltaram.map((k) => `<li><code>${esc(k)}</code> virou regra (${esc(regraDe.get(k).regra)}) e voltou a acontecer: a regra não está pegando.</li>`),
  ];

  const cartao = (o) => {
    const cs = corrDe.get(o.id) ?? [];
    const estado = cs.length ? 'corrigida' : 'aberta';
    const semCommit = cs.length > 0 && !cs.some((c) => /^https?:\/\//.test(c.link));
    const p = regraDe.get(o.chave);
    const vezes = vezesDe.get(o.chave);
    const marcas = [
      `<span class="estado ${estado}">${estado}</span>`,
      vezes >= 2 ? `<span class="marca repete">${vezes}× esta chave</span>` : '',
      p ? `<span class="marca regra" title="${esc(p.regra)}">virou regra</span>` : '',
      voltou(o) ? '<span class="marca voltou">voltou depois da regra</span>' : '',
    ].join('');
    const correcao = cs.length
      ? cs
          .map((c) =>
            /^https?:\/\//.test(c.link)
              ? `<p><b>Como foi corrigido</b> <span class="data">${esc(c.data)}</span><br>${esc(c.como)} · ${link(c.link, 'ver o commit')}</p>`
              : `<p><b>Como foi corrigido</b> <span class="data">${esc(c.data)}</span> <span class="marca semcommit">falta o commit</span><br>${esc(c.como)} · <code>${esc(c.link)}</code></p>`,
          )
          .join('')
      : '<p class="pendente">Ainda sem correção registrada.</p>';
    return `<article data-repo="${esc(o.repo)}" data-estado="${estado}" data-repete="${vezes >= 2}" data-semcommit="${semCommit}">
  <header><span class="id">#${o.id}</span> <span class="data">${esc(o.data)}</span> <code>${esc(o.chave)}</code> ${marcas}</header>
  <h3>${esc(o.tarefa)}</h3>
  <p><b>O que foi relatado</b><br>${esc(o.oQue)} · ${link(o.prova, 'ver a prova')}</p>
  ${correcao}
</article>`;
  };

  const blocos = repos
    .map((r) => {
      const doRepo = ocorrencias.filter((o) => o.repo === r).sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);
      const ab = doRepo.filter((o) => !corrDe.has(o.id)).length;
      return `<section class="repo" data-repo="${esc(r)}">
  <h2>${esc(r)} <small>${doRepo.length} ocorrência(s), ${ab} aberta(s)</small></h2>
  ${doRepo.map(cartao).join('\n')}
</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Falhas dos agentes</title>
<style>
  :root { color-scheme: light dark; --fundo:#fafaf9; --texto:#1c1917; --suave:#78716c; --linha:#e7e5e4; --cartao:#fff;
    --aberta:#b45309; --corrigida:#15803d; --regra:#1d4ed8; --voltou:#b91c1c; }
  @media (prefers-color-scheme: dark) { :root { --fundo:#1c1917; --texto:#f5f5f4; --suave:#a8a29e; --linha:#44403c; --cartao:#292524;
    --aberta:#fbbf24; --corrigida:#4ade80; --regra:#93c5fd; --voltou:#f87171; } }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.5 system-ui, sans-serif; background:var(--fundo); color:var(--texto); }
  main { max-width: 900px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { margin:0 0 4px; font-size:26px; } .sub { color:var(--suave); margin:0 0 24px; }
  .numeros { display:grid; grid-template-columns: repeat(auto-fit, minmax(140px,1fr)); gap:12px; margin-bottom:24px; }
  .numeros div { background:var(--cartao); border:1px solid var(--linha); border-radius:10px; padding:12px 14px; }
  .numeros b { display:block; font-size:24px; font-variant-numeric: tabular-nums; } .numeros span { color:var(--suave); font-size:13px; }
  .decisao { border:1px solid var(--voltou); border-radius:10px; padding:12px 16px; margin-bottom:24px; }
  .decisao h2 { font-size:16px; margin:0 0 6px; } .decisao ul { margin:0; padding-left:20px; }
  .filtros { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:24px; }
  .filtros select, .filtros button { font:inherit; padding:6px 12px; border-radius:999px; border:1px solid var(--linha); background:var(--cartao); color:var(--texto); cursor:pointer; }
  .filtros button[aria-pressed="true"] { border-color:var(--texto); font-weight:600; }
  .repo h2 { font-size:19px; margin:32px 0 12px; } .repo h2 small { color:var(--suave); font-weight:400; font-size:14px; }
  article { background:var(--cartao); border:1px solid var(--linha); border-radius:10px; padding:14px 16px; margin-bottom:12px; }
  article header { display:flex; flex-wrap:wrap; gap:8px; align-items:center; font-size:13px; }
  article h3 { font-size:16px; margin:8px 0; } article p { margin:8px 0 0; }
  .id, .data { color:var(--suave); font-variant-numeric: tabular-nums; } code { font-size:13px; }
  .estado, .marca { font-size:12px; padding:1px 8px; border-radius:999px; border:1px solid currentColor; }
  .semcommit { color:var(--aberta); } .aberta { color:var(--aberta); } .corrigida { color:var(--corrigida); } .regra { color:var(--regra); } .voltou { color:var(--voltou); } .repete { color:var(--suave); }
  .pendente { color:var(--suave); font-style:italic; } a { color:var(--regra); }
  .vazio { color:var(--suave); padding:24px 0; }
</style>
</head>
<body>
<main>
  <h1>Falhas dos agentes</h1>
  <p class="sub">Gerado em ${esc(agora.toLocaleString('pt-BR'))} a partir do falhas.md.</p>
  <div class="numeros">
    <div><b>${ocorrencias.length}</b><span>ocorrências</span></div>
    <div><b>${ocorrencias.length - abertas}</b><span>corrigidas${semCommit ? `, ${semCommit} sem commit` : ''}</span></div>
    <div><b>${abertas}</b><span>abertas</span></div>
    <div><b>${candidatas.length}</b><span>candidatas a regra</span></div>
    <div><b>${promovidas.length}</b><span>viraram regra</span></div>
  </div>
  ${decisao.length ? `<div class="decisao"><h2>Pedem sua decisão</h2><ul>${decisao.join('')}</ul></div>` : ''}
  <div class="filtros" role="group" aria-label="Filtros">
    <select id="repo" aria-label="Projeto"><option value="">Todos os projetos</option>${repos.map((r) => `<option>${esc(r)}</option>`).join('')}</select>
    <button data-estado="" aria-pressed="true">Todas</button>
    <button data-estado="aberta" aria-pressed="false">Abertas</button>
    <button data-estado="corrigida" aria-pressed="false">Corrigidas</button>
    <button data-estado="semcommit" aria-pressed="false">Sem commit</button>
    <button id="repete" aria-pressed="false">Só as que repetem</button>
  </div>
  ${ocorrencias.length ? blocos : '<p class="vazio">Nenhuma falha registrada ainda.</p>'}
</main>
<script>
  const f = { repo: '', estado: '', repete: false };
  function aplicar() {
    for (const a of document.querySelectorAll('article')) {
      a.hidden = (f.repo && a.dataset.repo !== f.repo) || (f.estado === 'semcommit' ? a.dataset.semcommit !== 'true' : f.estado && a.dataset.estado !== f.estado) || (f.repete && a.dataset.repete !== 'true');
    }
    for (const s of document.querySelectorAll('section.repo')) s.hidden = ![...s.querySelectorAll('article')].some((a) => !a.hidden);
  }
  document.getElementById('repo').onchange = (e) => { f.repo = e.target.value; aplicar(); };
  for (const b of document.querySelectorAll('button[data-estado]')) b.onclick = () => {
    f.estado = b.dataset.estado;
    for (const o of document.querySelectorAll('button[data-estado]')) o.setAttribute('aria-pressed', String(o === b));
    aplicar();
  };
  const r = document.getElementById('repete');
  r.onclick = () => { f.repete = !f.repete; r.setAttribute('aria-pressed', String(f.repete)); aplicar(); };
  const pedido = new URLSearchParams(location.search).get('repo');
  if (pedido) { document.getElementById('repo').value = pedido; f.repo = document.getElementById('repo').value; aplicar(); }
</script>
</body>
</html>
`;
}

function painel(semAbrir) {
  writeFileSync(CAMINHO_HTML, gerarPainel(ler(lerArquivo())));
  console.log(`✓ painel em ${CAMINHO_HTML}`);
  if (semAbrir) return;
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', CAMINHO_HTML]]
    : process.platform === 'darwin' ? ['open', [CAMINHO_HTML]]
    : ['xdg-open', [CAMINHO_HTML]];
  try {
    execFileSync(cmd, args, { stdio: 'ignore' });
  } catch {
    console.log('  Não consegui abrir sozinho: abra o arquivo no navegador.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [comando, ...resto] = process.argv.slice(2);
  try {
    if (comando === 'registrar') registrar(opcoes(resto));
    else if (comando === 'listar') listar();
    else if (comando === 'corrigir') corrigir(opcoes(resto));
    else if (comando === 'promover') promover(opcoes(resto));
    else if (comando === 'painel') painel(resto.includes('--sem-abrir'));
    else throw new Error('Comandos: registrar, listar, corrigir, promover, painel. Veja o topo de scripts/falha.mjs.');
  } catch (erro) {
    console.error(`✗ ${erro.message}`);
    process.exitCode = 1;
  }
}
