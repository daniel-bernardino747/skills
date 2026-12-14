#!/usr/bin/env node
/**
 * O quadro das espinhas: um kanban local com uma raia por projeto (todo repositório de
 * ~/Code com perfil da run-spine) e, em cada espinha aberta, as sub-issues por coluna.
 * O botão "Rodar spine" abre o coordenador no Orca com `/run-spine <n> --max <m>`.
 *
 * Os dados vêm do `gh` e do `git worktree list` na hora; nada fica guardado. O servidor só
 * escuta em 127.0.0.1, e o disparo exige o token que só a página servida conhece.
 *
 * Uso:
 *   npm run quadro                    sobe em http://127.0.0.1:4747 e abre o navegador
 *   npm run quadro -- --porta 5000 --sem-abrir
 */

import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAMINHO as FALHAS, gerarPainel, ler as lerFalhas } from './falha.mjs';
import { META, ler as lerRodadas, lerArquivo as lerArquivoRodadas, regua } from './rodada.mjs';

const CODE = process.env.QUADRO_CODE ?? join(homedir(), 'Code');
const FORA = new Set(['ready-for-human', 'needs-info', 'needs-triage', 'wontfix']);
export const COLUNAS = [
  ['pronta', 'Pronta'],
  ['bloqueada', 'Bloqueada'],
  ['andamento', 'Em andamento'],
  ['pr', 'PR aberto'],
  ['integrada', 'Integrada'],
  ['fora', 'Fora da rodada'],
];

/** Os campos que o quadro usa de um perfil da run-spine. */
export function lerPerfil(texto) {
  const campo = (nome) => texto.match(new RegExp(`^- \\*\\*${nome}:\\*\\*\\s*\`([^\`]+)\``, 'm'))?.[1] ?? null;
  const max = texto.match(/No máximo (\d+) worktrees/i);
  return { repo: campo('Repo'), clone: campo('Clone'), maxPadrao: max ? Number(max[1]) : 3 };
}

/** Os perfis em ~/Code/*\/docs/agents/run-spine*.md, sem o sandbox do eval. */
export function acharPerfis(code = CODE) {
  const perfis = new Map();
  for (const pasta of readdirSync(code, { withFileTypes: true })) {
    if (!pasta.isDirectory()) continue;
    const agents = join(code, pasta.name, 'docs', 'agents');
    if (!existsSync(agents)) continue;
    for (const arq of readdirSync(agents)) {
      if (!/^run-spine.*\.md$/.test(arq)) continue;
      const p = lerPerfil(readFileSync(join(agents, arq), 'utf8'));
      if (!p.repo || !p.clone || perfis.has(p.repo)) continue;
      if (existsSync(join(p.clone, '.eval-sandbox'))) continue;
      perfis.set(p.repo, { ...p, nome: p.repo.split('/')[1], perfil: join(agents, arq) });
    }
  }
  return [...perfis.values()].sort((a, b) => a.nome.localeCompare(b.nome));
}

/** Os números da linha `Blocked by: #a, #b` do corpo da issue. */
export function bloqueios(corpo) {
  const linha = String(corpo ?? '').match(/^\s*\**Blocked by:?\**:?\s*(.+)$/im)?.[1] ?? '';
  return [...linha.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
}

/**
 * A coluna de cada sub-issue: fechada é integrada; label de humano fica fora; PR aberto
 * vem antes de worktree; um bloqueio ainda aberto segura a issue; o resto está pronto.
 */
export function classificar(sub, { prs, worktrees, abertas }) {
  if (sub.state === 'CLOSED') return 'integrada';
  if (sub.labels.some((l) => FORA.has(l))) return 'fora';
  if (prs.some((p) => p.state === 'OPEN' && p.issue === sub.number)) return 'pr';
  if (worktrees.some((w) => w.issue === sub.number)) return 'andamento';
  if (bloqueios(sub.body).some((b) => abertas.has(b))) return 'bloqueada';
  return 'pronta';
}

const issueDaBranch = (nome) => Number(String(nome ?? '').match(/issue-(\d+)-/)?.[1] ?? NaN);

function rodar(cmd, args, opcoes = {}) {
  return new Promise((ok) => {
    execFile(cmd, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 32 * 1024 * 1024, windowsHide: true, ...opcoes }, (erro, saida, stderr) =>
      ok(erro ? { erro: (stderr || erro.message).trim() } : { saida }),
    );
  });
}

async function ghJson(...args) {
  const r = await rodar('gh', args);
  if (r.erro) throw new Error(`gh ${args.slice(0, 3).join(' ')}: ${r.erro.split('\n')[0]}`);
  return JSON.parse(r.saida || '[]');
}

async function worktreesDo(clone) {
  const r = await rodar('git', ['-C', clone, 'worktree', 'list', '--porcelain']);
  if (r.erro) return [];
  return r.saida
    .split(/\r?\n\r?\n/)
    .map((bloco) => ({
      caminho: bloco.match(/^worktree (.+)$/m)?.[1] ?? '',
      branch: bloco.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? '',
    }))
    .filter((w) => w.caminho);
}

/**
 * O que espera o usuário: as issues ready-for-human e needs-info abertas, com a espinha de
 * que fazem parte e as sub-issues que cada uma segura (as bloqueadas que a citam).
 */
export function esperaVoce(espinhas, humanas) {
  const vistas = new Map();
  for (const i of humanas) if (!vistas.has(i.number)) vistas.set(i.number, { ...i, espinha: null, destrava: [] });
  for (const e of espinhas) {
    for (const s of e.colunas.fora) if (vistas.has(s.number)) vistas.get(s.number).espinha = e.number;
    for (const s of e.colunas.bloqueada) for (const b of s.bloqueios) if (vistas.has(b)) vistas.get(b).destrava.push(s.number);
  }
  return [...vistas.values()].sort((a, b) => b.destrava.length - a.destrava.length || a.number - b.number);
}

/** O título do terminal do coordenador no Orca: o spinner e a tarefa em que ele está. */
async function progressoDoCoordenador(caminho) {
  const lista = await rodar('orca', ['terminal', 'list', '--worktree', `path:${caminho}`, '--json'], { timeout: 20_000 });
  if (lista.erro) return null;
  try {
    const terminais = JSON.parse(lista.saida)?.result?.terminals ?? [];
    const t = terminais.find((x) => x.agentIdentity === 'claude') ?? terminais[0];
    if (!t) return null;
    const show = await rodar('orca', ['terminal', 'show', '--terminal', t.handle, '--json'], { timeout: 20_000 });
    const term = JSON.parse(show.saida ?? '{}')?.result?.terminal;
    if (!term) return null;
    const desde = term.lastOutputAt ? Math.round((Date.now() - term.lastOutputAt) / 60_000) : null;
    return { titulo: String(term.title ?? '').trim(), desde };
  } catch {
    return null;
  }
}

/** Tudo de um projeto: espinhas abertas, sub-issues por coluna e se há coordenador. */
export async function lerProjeto(perfil) {
  const { repo, clone } = perfil;
  try {
    const humanas = (label) => ghJson('issue', 'list', '-R', repo, '--label', label, '--state', 'open', '--limit', '100', '--json', 'number,title,url');
    const [espinhas, prsCrus, wts, paraHumano, semInfo] = await Promise.all([
      ghJson('issue', 'list', '-R', repo, '--label', 'spine', '--state', 'open', '--limit', '50', '--json', 'number,title,url'),
      ghJson('pr', 'list', '-R', repo, '--state', 'all', '--limit', '200', '--json', 'number,headRefName,baseRefName,state,url'),
      worktreesDo(clone),
      humanas('ready-for-human'),
      humanas('needs-info'),
    ]);
    const prs = prsCrus.map((p) => ({ ...p, issue: issueDaBranch(p.headRefName) }));
    const worktrees = wts.map((w) => ({ ...w, issue: issueDaBranch(w.branch || w.caminho) }));
    const lidas = await Promise.all(
      espinhas.map(async (e) => {
        const subs = (
          await ghJson('issue', 'list', '-R', repo, '--search', `parent-issue:${repo}#${e.number}`, '--state', 'all', '--limit', '100', '--json', 'number,title,state,labels,body,url')
        ).map((s) => ({ ...s, labels: s.labels.map((l) => l.name) }));
        const abertas = new Set(subs.filter((s) => s.state !== 'CLOSED').map((s) => s.number));
        const colunas = Object.fromEntries(COLUNAS.map(([k]) => [k, []]));
        for (const s of subs) {
          const coluna = classificar(s, { prs, worktrees, abertas });
          const pr = prs.find((p) => p.issue === s.number && (coluna === 'integrada' ? p.state === 'MERGED' : p.state === 'OPEN'));
          colunas[coluna].push({ number: s.number, title: s.title, url: s.url, pr: pr ? { number: pr.number, url: pr.url } : null, bloqueios: bloqueios(s.body) });
        }
        const coordenador = worktrees.find((w) => new RegExp(`spine-${e.number}-coordenador`).test(`${w.branch} ${w.caminho}`));
        const prFinal = prs.find((p) => p.headRefName === `spine/${e.number}` && p.baseRefName === 'main' && p.state === 'OPEN');
        const progresso = coordenador ? await progressoDoCoordenador(coordenador.caminho) : null;
        return { ...e, colunas, total: subs.length, coordenador: coordenador?.caminho ?? null, progresso, prFinal: prFinal ? { number: prFinal.number, url: prFinal.url } : null };
      }),
    );
    const ordenadas = lidas.sort((a, b) => b.number - a.number);
    return { ...perfil, espinhas: ordenadas, espera: esperaVoce(ordenadas, [...paraHumano.map((i) => ({ ...i, label: 'ready-for-human' })), ...semInfo.map((i) => ({ ...i, label: 'needs-info' }))]) };
  } catch (erro) {
    return { ...perfil, espinhas: [], erro: erro.message };
  }
}

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function esperaHtml(projetos) {
  const itens = projetos.flatMap((p) => (p.espera ?? []).map((i) => ({ ...i, nome: p.nome })));
  if (!itens.length) return '';
  itens.sort((a, b) => b.destrava.length - a.destrava.length || a.nome.localeCompare(b.nome));
  const linha = (i) => `<li><span class="proj">${esc(i.nome)}</span> <a href="${esc(i.url)}" target="_blank" rel="noreferrer">#${i.number}</a> ${esc(i.title)}
    <span class="etiqueta">${esc(i.label)}</span>${i.espinha ? ` <span class="dica">espinha #${i.espinha}</span>` : ''}${
      i.destrava.length ? ` <b class="destrava">destrava ${i.destrava.map((n) => `#${n}`).join(', ')}</b>` : ''}</li>`;
  return `<section class="espera"><h2>Espera você <small>${itens.length} issue(s) ready-for-human ou needs-info, as que mais destravam primeiro</small></h2><ul>${itens.map(linha).join('')}</ul></section>`;
}

/** A página do quadro. `token` vai embutido para o disparo. */
export function gerarQuadro(projetos, token, agora = new Date()) {
  const cartao = (s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noreferrer">#${s.number}</a> ${esc(s.title)}${
    s.pr ? ` <a class="pr" href="${esc(s.pr.url)}" target="_blank" rel="noreferrer">PR #${s.pr.number}</a>` : ''
  }${s.bloqueios.length ? ` <span class="dica">bloqueada por ${s.bloqueios.map((b) => `#${b}`).join(', ')}</span>` : ''}</li>`;

  const espinha = (p, e) => {
    const prontas = e.colunas.pronta.length;
    const motivo = e.coordenador ? 'Já há um coordenador rodando nesta espinha.' : prontas === 0 ? 'Nenhuma sub-issue pronta.' : '';
    const opcoes = [1, 2, 3, 4].map((m) => `<option${m === p.maxPadrao ? ' selected' : ''}>${m}</option>`).join('');
    return `<article class="espinha">
  <header>
    <h3><a href="${esc(e.url)}" target="_blank" rel="noreferrer">#${e.number}</a> ${esc(e.title)}</h3>
    <div class="acoes">
      ${e.prFinal ? `<a class="pr" href="${esc(e.prFinal.url)}" target="_blank" rel="noreferrer">PR da espinha #${e.prFinal.number}</a>` : ''}
      ${e.coordenador ? `<span class="rodando" title="${esc(e.coordenador)}">coordenador rodando${e.progresso ? `: ${esc(e.progresso.titulo.slice(0, 80))}${e.progresso.desde !== null ? ` <small>(última saída há ${e.progresso.desde} min)</small>` : ''}` : ''}</span>` : ''}
      <label>--max <select>${opcoes}</select></label>
      <button class="rodar" data-repo="${esc(p.repo)}" data-n="${e.number}" data-titulo="${esc(e.title)}" data-prontas="${prontas}" data-total="${e.total}"
        ${motivo ? `disabled title="${esc(motivo)}"` : ''}>Rodar spine</button>
    </div>
  </header>
  ${e.total === 0 ? '<p class="dica">Sem sub-issues nativas.</p>' : `<div class="colunas">${COLUNAS.map(
    ([k, rotulo]) => `<section class="col ${k}"><h4>${rotulo} <span>${e.colunas[k].length}</span></h4><ul>${e.colunas[k].map(cartao).join('')}</ul></section>`,
  ).join('')}</div>`}
</article>`;
  };

  const reguas = regua(lerRodadas(lerArquivoRodadas()));
  const marcaRegua = (p) => {
    const r = reguas[p.nome];
    if (!r) return '<span class="regua">nenhuma rodada registrada</span>';
    return `<span class="regua${r.liberada ? ' liberada' : ''}" title="Última: ${esc(r.ultima.espinha)} em ${esc(r.ultima.data)}">${r.seguidas} de ${META} rodadas limpas seguidas${r.liberada ? ' · liberada para rodar sozinha' : ''}</span>`;
  };
  const raia = (p) => `<section class="raia">
  <h2>${esc(p.nome)} <small>${esc(p.repo)}</small> ${marcaRegua(p)} <a class="falhas" href="/falhas?repo=${encodeURIComponent(p.nome)}" target="_blank">falhas</a></h2>
  ${p.erro ? `<p class="erro">Não consegui ler: ${esc(p.erro)}</p>` : p.espinhas.length ? p.espinhas.map((e) => espinha(p, e)).join('\n') : '<p class="dica">Nenhuma espinha aberta.</p>'}
</section>`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Quadro das espinhas</title>
<style>
  :root { color-scheme: light dark; --fundo:#fafaf9; --texto:#1c1917; --suave:#78716c; --linha:#e7e5e4; --cartao:#fff; --azul:#1d4ed8; --verde:#15803d; --ambar:#b45309; --vermelho:#b91c1c; }
  @media (prefers-color-scheme: dark) { :root { --fundo:#1c1917; --texto:#f5f5f4; --suave:#a8a29e; --linha:#44403c; --cartao:#292524; --azul:#93c5fd; --verde:#4ade80; --ambar:#fbbf24; --vermelho:#f87171; } }
  * { box-sizing:border-box; }
  body { margin:0; font:14px/1.45 system-ui, sans-serif; background:var(--fundo); color:var(--texto); }
  main { max-width:1400px; margin:0 auto; padding:28px 20px 64px; }
  .topo { display:flex; align-items:baseline; gap:16px; flex-wrap:wrap; } h1 { margin:0; font-size:24px; }
  .sub { color:var(--suave); } .topo button { font:inherit; padding:6px 14px; border-radius:999px; border:1px solid var(--linha); background:var(--cartao); color:var(--texto); cursor:pointer; }
  .raia h2 { font-size:19px; margin:32px 0 12px; display:flex; gap:10px; align-items:baseline; } .raia h2 small { color:var(--suave); font-weight:400; font-size:13px; }
  a { color:var(--azul); } .falhas { font-size:13px; font-weight:400; }
  .espinha { background:var(--cartao); border:1px solid var(--linha); border-radius:12px; padding:14px 16px; margin-bottom:14px; }
  .espinha header { display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; align-items:center; }
  .espinha h3 { margin:0; font-size:16px; } .acoes { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .acoes select { font:inherit; } .rodar { font:inherit; font-weight:600; padding:6px 14px; border-radius:8px; border:0; background:var(--azul); color:var(--fundo); cursor:pointer; }
  .rodar:disabled { opacity:.4; cursor:not-allowed; } .rodando { color:var(--verde); font-weight:600; }
  .colunas { display:grid; grid-template-columns:repeat(6, minmax(0,1fr)); gap:10px; margin-top:12px; }
  @media (max-width: 1000px) { .colunas { grid-template-columns:repeat(2, minmax(0,1fr)); } }
  .col { border-top:3px solid var(--linha); padding-top:6px; } .col h4 { margin:0 0 6px; font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:var(--suave); }
  .col h4 span { font-variant-numeric:tabular-nums; } .col ul { list-style:none; margin:0; padding:0; } .col li { padding:6px 0; border-bottom:1px solid var(--linha); }
  .pronta { border-color:var(--azul); } .bloqueada { border-color:var(--ambar); } .andamento { border-color:var(--verde); } .pr { } .col.pr { border-color:var(--verde); } .integrada { border-color:var(--suave); } .fora { border-color:var(--vermelho); }
  .dica { color:var(--suave); font-size:12px; } .erro { color:var(--vermelho); } a.pr { font-size:12px; }
  .espera { background:var(--cartao); border:1px solid var(--ambar); border-radius:12px; padding:12px 16px; margin-top:20px; }
  .espera h2 { margin:0 0 8px; font-size:17px; } .espera h2 small { color:var(--suave); font-weight:400; font-size:13px; }
  .espera ul { list-style:none; margin:0; padding:0; } .espera li { padding:6px 0; border-bottom:1px solid var(--linha); }
  .proj { font-weight:600; } .etiqueta { font-size:11px; padding:1px 7px; border-radius:999px; border:1px solid var(--vermelho); color:var(--vermelho); }
  .destrava { color:var(--ambar); font-size:13px; } .regua { font-size:12px; font-weight:400; color:var(--suave); border:1px solid var(--linha); border-radius:999px; padding:1px 8px; }
  .regua.liberada { color:var(--verde); border-color:var(--verde); }
  dialog { border:1px solid var(--linha); border-radius:12px; background:var(--cartao); color:var(--texto); max-width:480px; }
  dialog menu { display:flex; justify-content:flex-end; gap:8px; padding:0; margin:16px 0 0; } dialog button { font:inherit; padding:6px 14px; border-radius:8px; border:1px solid var(--linha); background:var(--cartao); color:var(--texto); cursor:pointer; }
  dialog button.sim { background:var(--azul); color:var(--fundo); border:0; font-weight:600; }
  #aviso { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background:var(--texto); color:var(--fundo); padding:10px 16px; border-radius:8px; display:none; max-width:90vw; }
</style>
</head>
<body>
<main>
  <div class="topo"><h1>Quadro das espinhas</h1><span class="sub">Lido do GitHub e das worktrees em ${esc(agora.toLocaleString('pt-BR'))}.</span><button onclick="location.reload()">Atualizar</button><a href="/falhas" target="_blank">Painel de falhas</a></div>
  ${esperaHtml(projetos)}
  ${projetos.map(raia).join('\n')}
</main>
<dialog id="confirmar"><form method="dialog"><p id="texto"></p><menu><button value="nao">Cancelar</button><button class="sim" value="sim">Rodar</button></menu></form></dialog>
<div id="aviso" role="status"></div>
<script>
  const TOKEN = ${JSON.stringify(token)};
  const dlg = document.getElementById('confirmar');
  const aviso = (t) => { const a = document.getElementById('aviso'); a.textContent = t; a.style.display = 'block'; setTimeout(() => (a.style.display = 'none'), 8000); };
  for (const b of document.querySelectorAll('button.rodar')) b.onclick = () => {
    const max = b.parentElement.querySelector('select').value;
    document.getElementById('texto').textContent =
      'Abrir o coordenador no Orca com /run-spine ' + b.dataset.n + ' --max ' + max + ' em ' + b.dataset.repo + '? ' +
      'Espinha: "' + b.dataset.titulo + '". ' + b.dataset.prontas + ' de ' + b.dataset.total + ' sub-issues prontas. ' +
      'Ele abre worktrees e agentes, gasta a sua assinatura e termina num PR para a main, sem merge.';
    dlg.returnValue = '';
    dlg.onclose = async () => {
      if (dlg.returnValue !== 'sim') return;
      b.disabled = true; b.textContent = 'Abrindo…';
      const r = await fetch('/rodar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-quadro-token': TOKEN }, body: JSON.stringify({ repo: b.dataset.repo, n: Number(b.dataset.n), max: Number(max) }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { aviso('Coordenador aberto no Orca (' + (j.worktree || 'worktree nova') + '). Acompanhe por lá.'); setTimeout(() => location.reload(), 3000); }
      else { aviso('Não abriu: ' + (j.erro || r.status)); b.disabled = false; b.textContent = 'Rodar spine'; }
    };
    dlg.showModal();
  };
</script>
</body>
</html>
`;
}

/** Abre o coordenador no Orca, como o eval da run-spine faz. */
async function abrirCoordenador(perfil, n, max) {
  const status = await rodar('orca', ['status', '--json'], { timeout: 30_000 });
  if (status.erro || !JSON.parse(status.saida)?.result?.runtime?.reachable) throw new Error('O Orca não está aberto. Abra o Orca e tente de novo.');
  const args = ['worktree', 'create', '--repo', `path:${perfil.clone}`, '--name', `spine-${n}-coordenador`, '--agent', 'claude', '--prompt', `/run-spine ${n} --max ${max}`, '--no-parent', '--activate', '--json'];
  const r = await rodar('orca', args, { timeout: 120_000 });
  if (r.erro) throw new Error(r.erro.split('\n')[0]);
  const j = JSON.parse(r.saida);
  if (j.ok === false) throw new Error(j.error?.message ?? 'o Orca recusou');
  return j.result?.worktree?.path ?? null;
}

function lerCorpo(req) {
  return new Promise((ok, falha) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 10_000) req.destroy(); });
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { falha(e); } });
  });
}

let cacheProto = null;
export function criarServidor({ porta, token = randomBytes(24).toString('hex') }) {
  const responder = (res, codigo, tipo, corpo) => { res.writeHead(codigo, { 'content-type': tipo, 'cache-control': 'no-store' }); res.end(corpo); };
  const json = (res, codigo, obj) => responder(res, codigo, 'application/json; charset=utf-8', JSON.stringify(obj));
  return createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    try {
      if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('variante')) {
        // PROTÓTIPO: três visuais do quadro. Os dados ficam 2 min em memória para trocar de variante rápido.
        if (!cacheProto || Date.now() - cacheProto.em > 120_000) cacheProto = { em: Date.now(), projetos: await Promise.all(acharPerfis().map(lerProjeto)) };
        const { gerarPrototipo } = await import('./quadro-prototipo.mjs');
        const reguas = regua(lerRodadas(lerArquivoRodadas()));
        return responder(res, 200, 'text/html; charset=utf-8', gerarPrototipo(cacheProto.projetos, token, { variante: url.searchParams.get('variante'), projeto: url.searchParams.get('projeto'), reguas, meta: META }));
      }
      if (req.method === 'GET' && url.pathname === '/') {
        const projetos = await Promise.all(acharPerfis().map(lerProjeto));
        return responder(res, 200, 'text/html; charset=utf-8', gerarQuadro(projetos, token));
      }
      if (req.method === 'GET' && url.pathname === '/falhas') {
        const conteudo = existsSync(FALHAS) ? readFileSync(FALHAS, 'utf8') : '';
        return responder(res, 200, 'text/html; charset=utf-8', gerarPainel(lerFalhas(conteudo)));
      }
      if (req.method === 'POST' && url.pathname === '/rodar') {
        const origem = req.headers.origin;
        if (req.headers['x-quadro-token'] !== token || (origem && origem !== `http://127.0.0.1:${porta}` && origem !== `http://localhost:${porta}`)) {
          return json(res, 403, { erro: 'pedido recusado' });
        }
        const { repo, n, max } = await lerCorpo(req);
        const perfil = acharPerfis().find((p) => p.repo === repo);
        if (!perfil || !Number.isInteger(n) || n < 1 || !Number.isInteger(max) || max < 1 || max > 4) return json(res, 400, { erro: 'repo, espinha ou --max inválidos' });
        const projeto = await lerProjeto(perfil);
        const e = projeto.espinhas.find((x) => x.number === n);
        if (!e) return json(res, 400, { erro: `a #${n} não é uma espinha aberta de ${repo}` });
        if (e.coordenador) return json(res, 409, { erro: 'já há um coordenador rodando nesta espinha' });
        const worktree = await abrirCoordenador(perfil, n, max);
        console.log(`▶ ${repo} #${n} --max ${max}: coordenador em ${worktree ?? '(worktree nova)'}`);
        return json(res, 200, { worktree });
      }
      responder(res, 404, 'text/plain; charset=utf-8', 'não encontrado');
    } catch (erro) {
      json(res, 500, { erro: erro.message });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const porta = Number(argv[argv.indexOf('--porta') + 1]) || 4747;
  criarServidor({ porta }).listen(porta, '127.0.0.1', () => {
    const endereco = `http://127.0.0.1:${porta}`;
    console.log(`Quadro das espinhas em ${endereco} (Ctrl+C para parar)`);
    if (argv.includes('--sem-abrir')) return;
    const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', endereco]] : process.platform === 'darwin' ? ['open', [endereco]] : ['xdg-open', [endereco]];
    try { execFileSync(cmd, args, { stdio: 'ignore' }); } catch { /* abra o endereço no navegador */ }
  });
}

