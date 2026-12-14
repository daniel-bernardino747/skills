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
import { CSS_BASE, FONTES, ICONE, esc, link } from './visual.mjs';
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

const ESTADOS = {
  integrada: ['integrada', 'var(--verde)', true],
  pr: ['PR aberto', 'var(--azul)', true],
  andamento: ['em andamento', 'var(--roxo)', true],
  pronta: ['pronta', 'var(--texto)', false],
  bloqueada: ['bloqueada', 'var(--ambar)', false],
  fora: ['fora da rodada', '#6b6b74', false],
};
const ORDEM = ['integrada', 'pr', 'andamento', 'pronta', 'bloqueada', 'fora'];

function marcaRegua(r) {
  const feitas = r?.seguidas ?? 0;
  const pontos = Array.from({ length: META }, (_, i) => `<i class="${i < feitas ? 'cheio' : ''}"></i>`).join('');
  const texto = !r ? 'sem rodadas' : r.liberada ? 'liberada para rodar sozinha' : `${feitas}/${META} limpas`;
  return `<span class="regua${r?.liberada ? ' liberada' : ''}" title="${r ? `${feitas} de ${META} rodadas limpas seguidas; última: ${esc(r.ultima.espinha)} em ${esc(r.ultima.data)}` : 'Nenhuma rodada registrada'}"><span class="pontos">${pontos}</span>${texto}</span>`;
}

/** O disparo da run-spine, ou o motivo de não dar para rodar agora. */
function controleRodar(p, e) {
  const prontas = e.colunas.pronta.length;
  if (e.coordenador) return `<span class="parado"><span class="pulso"></span>Coordenador rodando</span>`;
  if (!prontas) return '<span class="parado">Nenhuma sub-issue pronta</span>';
  const opcoes = [1, 2, 3, 4].map((m) => `<option${m === p.maxPadrao ? ' selected' : ''}>${m}</option>`).join('');
  return `<span class="rodar-grupo"><label class="max"><span>agentes</span><select aria-label="Agentes ao mesmo tempo">${opcoes}</select></label>
    <button class="rodar" data-repo="${esc(p.repo)}" data-n="${e.number}" data-titulo="${esc(e.title)}" data-prontas="${prontas}" data-total="${e.total}">${ICONE.play}Rodar espinha</button></span>`;
}

/** O projeto aberto por padrão: o que tem mais sub-issues esperando o usuário destravar. */
function projetoPadrao(projetos) {
  const peso = (p) => (p.espera ?? []).reduce((s, i) => s + i.destrava.length, 0) * 100 + (p.espera ?? []).length;
  return [...projetos].sort((a, b) => peso(b) - peso(a))[0];
}

/** A página do quadro: os projetos à esquerda, um projeto por vez, cada espinha como trilho. */
export function gerarQuadro(projetos, token, agora = new Date(), { projeto, reguas } = {}) {
  reguas ??= regua(lerRodadas(lerArquivoRodadas()));
  const atual = projetos.find((p) => p.nome === projeto) ?? projetoPadrao(projetos);

  const lateral = `<nav class="lateral" aria-label="Projetos">
    <a class="marca" href="/">Quadro</a>
    <ol>${projetos
      .map((p) => {
        const n = (p.espera ?? []).length;
        const rodando = p.espinhas.some((e) => e.coordenador);
        return `<li><a class="item" href="/?projeto=${encodeURIComponent(p.nome)}"${p === atual ? ' aria-current="page"' : ''}>
          <span class="nome">${esc(p.nome)}</span>
          <span class="sub">${p.erro ? '<b>não carregou</b>' : `${p.espinhas.length} espinha${p.espinhas.length === 1 ? '' : 's'}${n ? ` · <b>${n} com você</b>` : ''}${rodando ? ' · rodando' : ''}`}</span>
          ${marcaRegua(reguas[p.nome])}
        </a></li>`;
      })
      .join('')}</ol>
    <div class="pe">
      <a href="/falhas" target="_blank">Painel de falhas ${ICONE.externo}</a>
      <a href="${atual ? `/?projeto=${encodeURIComponent(atual.nome)}` : '/'}">${ICONE.atualizar} Atualizar</a>
      <small>Lido às ${esc(agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</small>
    </div>
  </nav>`;

  if (!atual) return pagina(lateral, '<main class="palco"><p class="vazio">Nenhum projeto com perfil da run-spine (docs/agents/run-spine.md) foi encontrado.</p></main>', token);

  const li = (i) => `<li>${link(i.url, `<span class="num">#${i.number}</span> ${esc(i.title)}`)}${i.destrava.length ? `<span class="destrava">destrava ${i.destrava.map((n) => `#${n}`).join(' ')}</span>` : ''}</li>`;
  const espera = [...(atual.espera ?? [])].sort((a, b) => b.destrava.length - a.destrava.length || a.number - b.number);
  const chave = espera.filter((i) => i.destrava.length);
  const resto = espera.filter((i) => !i.destrava.length);
  const comVoce = espera.length
    ? `<section class="destaque"><h2>${chave.length ? `${chave.length} com você ${chave.length === 1 ? 'segura' : 'seguram'} os agentes` : `${espera.length} com você`}</h2>
      ${chave.length ? `<ul>${chave.map(li).join('')}</ul>` : ''}
      ${resto.length ? `<details${chave.length ? '' : ' open'}><summary>${chave.length ? `Mais ${resto.length} que não ${resto.length === 1 ? 'segura' : 'seguram'} nada` : 'Ver todas'}</summary><ul>${resto.map(li).join('')}</ul></details>` : ''}
    </section>`
    : '';

  const espinha = (e) => {
    const c = Object.fromEntries(ORDEM.map((k) => [k, e.colunas[k].length]));
    const nos = ORDEM.flatMap((k) => e.colunas[k].map((s) => ({ ...s, k })));
    return `<article class="esp">
      <header>
        <div><h2>${link(e.url, esc(e.title))}</h2>
          <p class="meta">#${e.number} · ${c.integrada} de ${e.total} integradas · ${c.pronta} pronta${c.pronta === 1 ? '' : 's'}${c.bloqueada ? ` · ${c.bloqueada} bloqueada${c.bloqueada === 1 ? '' : 's'}` : ''}${e.prFinal ? ` · ${link(e.prFinal.url, `PR final #${e.prFinal.number}`)}` : ''}</p></div>
        ${controleRodar(atual, e)}
      </header>
      ${e.coordenador && e.progresso ? `<p class="vivo">${esc(e.progresso.titulo.slice(0, 120))}${e.progresso.desde !== null ? ` <span>· última saída há ${e.progresso.desde} min</span>` : ''}</p>` : ''}
      ${nos.length ? `<ol class="trilho">${nos
        .map((s) => {
          const [nome, cor, cheio] = ESTADOS[s.k];
          const extra = s.k === 'bloqueada' && s.bloqueios.length ? `: espera ${s.bloqueios.map((b) => `#${b}`).join(' ')}` : '';
          return `<li class="no${cheio ? ' cheio' : ''}${s.k === 'integrada' ? ' feito' : ''}" style="--cor:${cor}"><span class="bolinha"></span><span class="rotulo">${link(s.url, `<b>#${s.number}</b> ${esc(s.title)}`)}${s.pr ? ` ${link(s.pr.url, `PR #${s.pr.number}`, 'pr')}` : ''}<span class="estado-texto">${nome}${extra}</span></span></li>`;
        })
        .join('')}</ol>` : '<p class="vazio">Sem sub-issues.</p>'}
    </article>`;
  };

  const palco = `<main class="palco">
    <header class="cab"><h1>${esc(atual.nome)}</h1><p>${esc(atual.repo)} · ${link(`/falhas?repo=${encodeURIComponent(atual.nome)}`, 'falhas deste projeto')}</p></header>
    ${atual.erro ? `<p class="erro">Não consegui ler este projeto: ${esc(atual.erro)}</p>` : ''}
    ${comVoce}
    ${atual.espinhas.map(espinha).join('') || '<p class="vazio">Nenhuma espinha aberta neste projeto.</p>'}
  </main>`;
  return pagina(lateral, palco, token);
}

function pagina(lateral, palco, token) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Quadro das espinhas</title>${FONTES}
<style>${CSS_BASE}
.esp{padding:28px 0;border-top:1px solid var(--linha)}
.esp>header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:22px}
.esp h2{font-size:24px;line-height:1.2}.esp h2 a{text-decoration:none}.esp h2 a:hover{color:var(--verde)}
.meta{color:var(--fraco);margin:6px 0 0;font:13px 'Geist Mono'}.meta a{color:var(--azul)}
.vivo{color:var(--verde);font-size:13px;margin:-8px 0 18px}.vivo span{color:var(--fraco)}
.rotulo a{text-decoration:none}.rotulo a:hover b{color:var(--verde)}.no.feito .rotulo>a{color:var(--suave)}
.rotulo .pr{color:var(--azul);font-size:13px;margin-left:6px}
.destaque .destrava{color:var(--ambar);font-size:13px;white-space:nowrap}
.rodar-grupo{display:inline-flex;align-items:center;gap:10px;white-space:nowrap}
.max{display:inline-flex;align-items:center;gap:6px;color:var(--fraco);font:12px 'Geist Mono'}
select{background:var(--fundo2);color:var(--texto);border:1px solid var(--linha2);border-radius:999px;padding:4px 8px;font:13px 'Geist'}
button.rodar{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:8px 16px;background:var(--verde);color:#04130d;font:600 14px 'Geist';cursor:pointer;transition:transform .15s cubic-bezier(.16,1,.3,1),box-shadow .2s}
button.rodar:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 6px 18px -6px rgba(0,187,127,.6)}
button.rodar:disabled{opacity:.6;cursor:progress}
.parado{display:inline-flex;align-items:center;gap:8px;color:var(--fraco);font-size:13px;white-space:nowrap}
.erro{color:var(--vermelho)}
@media (max-width:900px){.esp>header{flex-direction:column}}
</style></head><body><div class="casca">${lateral}${palco}</div>
<dialog id="confirmar"><form method="dialog"><p id="texto"></p><menu><button value="nao">Cancelar</button><button value="sim">Abrir coordenador</button></menu></form></dialog>
<div class="aviso" id="aviso" role="status"></div>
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
      b.disabled = true; b.lastChild.textContent = 'Abrindo…';
      const r = await fetch('/rodar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-quadro-token': TOKEN }, body: JSON.stringify({ repo: b.dataset.repo, n: Number(b.dataset.n), max: Number(max) }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { aviso('Coordenador aberto no Orca (' + (j.worktree || 'worktree nova') + '). Acompanhe por lá.'); setTimeout(() => location.reload(), 3000); }
      else { aviso('Não abriu: ' + (j.erro || r.status)); b.disabled = false; b.lastChild.textContent = 'Rodar espinha'; }
    };
    dlg.showModal();
  };
</script></body></html>`;
}

export function criarServidor({ porta, token = randomBytes(24).toString('hex') }) {
  const responder = (res, codigo, tipo, corpo) => { res.writeHead(codigo, { 'content-type': tipo, 'cache-control': 'no-store' }); res.end(corpo); };
  const json = (res, codigo, obj) => responder(res, codigo, 'application/json; charset=utf-8', JSON.stringify(obj));
  return createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${porta}`);
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        const projetos = await Promise.all(acharPerfis().map(lerProjeto));
        return responder(res, 200, 'text/html; charset=utf-8', gerarQuadro(projetos, token, new Date(), { projeto: url.searchParams.get('projeto') }));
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

