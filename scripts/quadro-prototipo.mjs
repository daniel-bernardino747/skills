/**
 * PROTÓTIPO — jogar fora depois de escolher. Três visuais do quadro das espinhas, com os
 * mesmos dados reais, trocados por `?variante=A|B|C` e pela barra flutuante (← →).
 * Pergunta que responde: como o quadro deve parecer para dar vontade de usar?
 * Só a variante vencedora vira código de verdade em quadro.mjs; o resto vai para uma
 * branch descartável.
 */

import { COLUNAS } from './quadro.mjs';

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const link = (url, texto, cls = '') => `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noreferrer">${texto}</a>`;

export const VARIANTES = [
  ['A', 'Fila: o que espera você primeiro'],
  ['B', 'Linha: kanban de tudo junto'],
  ['C', 'Projetos: um por vez, a espinha como trilho'],
];

const ICONE = {
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5-7-4.5z" fill="currentColor"/></svg>',
  seta: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  externo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3L7 9M11 9.5V13H3V5h3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  anterior: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  proximo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

const ESTADO = { pronta: 'pronta', bloqueada: 'bloqueada', andamento: 'em andamento', pr: 'PR aberto', integrada: 'integrada', fora: 'fora da rodada' };

/** O controle de disparo: o mesmo POST /rodar do quadro atual, com confirmação. */
function rodar(p, e, { compacto = false } = {}) {
  const prontas = e.colunas.pronta.length;
  const motivo = e.coordenador ? 'Coordenador já rodando' : prontas === 0 ? 'Nada pronto' : '';
  if (motivo) return `<span class="parado">${e.coordenador ? '<span class="pulso"></span>' : ''}${esc(motivo)}</span>`;
  const opcoes = [1, 2, 3, 4].map((m) => `<option${m === p.maxPadrao ? ' selected' : ''}>${m}</option>`).join('');
  return `<span class="rodar-grupo${compacto ? ' compacto' : ''}">
    <label class="max"><span>máx</span><select aria-label="Agentes ao mesmo tempo">${opcoes}</select></label>
    <button class="rodar" data-repo="${esc(p.repo)}" data-n="${e.number}" data-titulo="${esc(e.title)}" data-prontas="${prontas}" data-total="${e.total}">${ICONE.play}<span>Rodar espinha</span></button>
  </span>`;
}

function regua(r, meta) {
  const feitas = r?.seguidas ?? 0;
  const pontos = Array.from({ length: meta }, (_, i) => `<i class="${i < feitas ? 'cheio' : ''}"></i>`).join('');
  return `<span class="regua${r?.liberada ? ' liberada' : ''}" title="${r ? `${feitas} de ${meta} rodadas limpas seguidas` : 'Nenhuma rodada registrada'}"><span class="pontos">${pontos}</span><span>${r ? `${feitas}/${meta} limpas` : 'sem rodadas'}</span></span>`;
}

const esperaDe = (projetos) =>
  projetos.flatMap((p) => (p.espera ?? []).map((i) => ({ ...i, nome: p.nome }))).sort((a, b) => b.destrava.length - a.destrava.length || a.nome.localeCompare(b.nome));

const contagem = (e) => Object.fromEntries(COLUNAS.map(([k]) => [k, e.colunas[k].length]));

/* ---------------------------------------------------------------- A: Fila */
function varianteA(projetos, { reguas, meta }) {
  const espera = esperaDe(projetos);
  const chave = espera.filter((i) => i.destrava.length);
  const resto = espera.filter((i) => !i.destrava.length);
  const item = (i) => `<li class="fila-item">
      <span class="proj">${esc(i.nome)}</span>
      <div class="fila-texto">${link(i.url, `${esc(i.title)}`, 'titulo')}
        <span class="meta">#${i.number} · ${esc(i.label)}${i.espinha ? ` · espinha #${i.espinha}` : ''}</span></div>
      ${i.destrava.length ? `<span class="destrava"><b>${i.destrava.length}</b> destrava ${i.destrava.map((n) => `#${n}`).join(' ')}</span>` : '<span class="destrava vazio">não segura nada</span>'}
    </li>`;
  const barra = (e) => {
    const c = contagem(e);
    const total = Math.max(1, e.total);
    return `<span class="barra" role="img" aria-label="${COLUNAS.map(([k, n]) => `${c[k]} ${n}`).join(', ')}">${COLUNAS.map(([k]) => (c[k] ? `<i class="s-${k}" style="flex:${c[k] / total}"></i>` : '')).join('')}</span>`;
  };
  const linhas = projetos.map(
    (p) => `<section class="grupo"><header><b>${esc(p.nome)}</b>${regua(reguas[p.nome], meta)}</header>${p.espinhas
      .map(
        (e) => `<div class="linha">
      <div class="col-esp">${link(e.url, `<span class="num">#${e.number}</span> ${esc(e.title)}`)}${e.coordenador ? `<span class="vivo">coordenador rodando${e.progresso ? ` · ${esc(e.progresso.titulo.slice(0, 60))}` : ''}</span>` : ''}${e.prFinal ? link(e.prFinal.url, `PR final #${e.prFinal.number}`, 'prfinal') : ''}</div>
      <div class="col-barra">${barra(e)}<span class="nums">${e.colunas.integrada.length}/${e.total} integradas · ${e.colunas.pronta.length} prontas · ${e.colunas.bloqueada.length} bloqueadas</span></div>
      <div class="col-acao">${rodar(p, e, { compacto: true })}</div>
    </div>`,
      )
      .join('')}</section>`,
  );
  return `<div class="A">
  <header class="topo"><h1>Espera você</h1><p>${espera.length} issues com você. ${chave.length ? `${chave.length} delas seguram trabalho dos agentes: comece por elas.` : 'Nenhuma segura trabalho dos agentes agora.'}</p></header>
  ${chave.length ? `<ol class="fila chave">${chave.map(item).join('')}</ol>` : ''}
  ${resto.length ? `<details class="resto"><summary>Outras ${resto.length}, que não seguram nenhuma sub-issue</summary><ol class="fila">${resto.map(item).join('')}</ol></details>` : ''}
  <h2>Espinhas</h2>
  <div class="legenda">${COLUNAS.map(([k, n]) => `<span><i class="s-${k}"></i>${n}</span>`).join('')}</div>
  <div class="livro">${linhas.join('')}</div>
</div>`;
}

/* ---------------------------------------------------------------- B: Linha */
function varianteB(projetos, { reguas, meta }) {
  const espera = esperaDe(projetos);
  const cartoes = Object.fromEntries(COLUNAS.map(([k]) => [k, []]));
  for (const p of projetos) for (const e of p.espinhas) for (const [k] of COLUNAS) for (const s of e.colunas[k]) cartoes[k].push({ ...s, nome: p.nome, espinha: e });
  const cartao = (s) => `<li class="cartao" data-proj="${esc(s.nome)}">
      <span class="proj">${esc(s.nome)} · #${s.espinha.number}</span>
      ${link(s.url, esc(s.title), 'titulo')}
      <span class="rodape">#${s.number}${s.pr ? ` · ${link(s.pr.url, `PR #${s.pr.number}`)}` : ''}${s.bloqueios?.length ? ` · espera ${s.bloqueios.map((b) => `#${b}`).join(' ')}` : ''}</span>
    </li>`;
  const cartaoEspera = (i) => `<li class="cartao humano" data-proj="${esc(i.nome)}">
      <span class="proj">${esc(i.nome)}${i.espinha ? ` · #${i.espinha}` : ''}</span>
      ${link(i.url, esc(i.title), 'titulo')}
      <span class="rodape">#${i.number} · ${esc(i.label)}${i.destrava.length ? ` · <b>destrava ${i.destrava.length}</b>` : ''}</span>
    </li>`;
  const colunas = [
    ['espera', 'Espera você', espera.map(cartaoEspera)],
    ...COLUNAS.filter(([k]) => k !== 'fora').map(([k, n]) => [k, n, cartoes[k].map(cartao)]),
  ];
  const prontas = projetos.flatMap((p) => p.espinhas.map((e) => ({ p, e })));
  return `<div class="B">
  <header class="topo">
    <h1>Quadro</h1>
    <nav class="filtros" aria-label="Projeto">${['todos', ...projetos.map((p) => p.nome)].map((n, i) => `<button class="pilula${i === 0 ? ' ativa' : ''}" data-filtro="${esc(n)}">${esc(n)}</button>`).join('')}</nav>
  </header>
  <section class="faixa" aria-label="Espinhas">${prontas
    .map(
      ({ p, e }) => `<div class="espinha-mini" data-proj="${esc(p.nome)}">
      <div><span class="proj">${esc(p.nome)}</span>${regua(reguas[p.nome], meta)}</div>
      ${link(e.url, `#${e.number} ${esc(e.title)}`, 'titulo')}
      ${rodar(p, e, { compacto: true })}
    </div>`,
    )
    .join('')}</section>
  <div class="trilhos">${colunas
    .map(
      ([k, n, itens]) => `<section class="coluna c-${k}${k === 'integrada' ? ' recolhida' : ''}">
      <h2><i class="s-${k}"></i>${n}<span class="n">${itens.length}</span></h2>
      <ol>${itens.join('') || '<li class="vazia">Nada aqui.</li>'}</ol>
    </section>`,
    )
    .join('')}</div>
</div>`;
}

/* ---------------------------------------------------------------- C: Projetos */
function varianteC(projetos, { reguas, meta, projeto }) {
  const atual = projetos.find((p) => p.nome === projeto) ?? projetos[0];
  const ordem = ['integrada', 'pr', 'andamento', 'pronta', 'bloqueada', 'fora'];
  const trilho = (e) => {
    const nos = ordem.flatMap((k) => e.colunas[k].map((s) => ({ ...s, k })));
    return `<ol class="trilho">${nos
      .map(
        (s) => `<li class="no s-${s.k}">${link(s.url, `<span class="bolinha"></span><span class="rotulo"><b>#${s.number}</b> ${esc(s.title)}<em>${ESTADO[s.k]}${s.bloqueios?.length && s.k === 'bloqueada' ? `: espera ${s.bloqueios.map((b) => `#${b}`).join(' ')}` : ''}</em></span>`)}</li>`,
      )
      .join('')}</ol>`;
  };
  const espinha = (e) => {
    const c = contagem(e);
    return `<article class="esp">
      <header>
        <div><h2>${link(e.url, esc(e.title))}</h2>
          <p class="meta">#${e.number} · ${c.integrada} de ${e.total} integradas · ${c.pronta} prontas${e.prFinal ? ` · ${link(e.prFinal.url, `PR final #${e.prFinal.number}`)}` : ''}</p></div>
        ${rodar(atual, e)}
      </header>
      ${e.coordenador ? `<p class="vivo"><span class="pulso"></span>Coordenador rodando${e.progresso ? `: ${esc(e.progresso.titulo.slice(0, 90))}` : ''}</p>` : ''}
      ${trilho(e)}
    </article>`;
  };
  const espera = (atual.espera ?? []).slice().sort((a, b) => b.destrava.length - a.destrava.length);
  return `<div class="C">
  <nav class="trilha-lateral" aria-label="Projetos">
    <p class="marca">Quadro</p>
    <ol>${projetos
      .map((p) => {
        const n = (p.espera ?? []).length;
        return `<li><a href="?variante=C&projeto=${encodeURIComponent(p.nome)}"${p === atual ? ' aria-current="page"' : ''}>
          <span class="nome">${esc(p.nome)}</span>
          <span class="sub">${p.espinhas.length} espinha(s)${n ? ` · <b>${n} com você</b>` : ''}</span>
          ${regua(reguas[p.nome], meta)}
        </a></li>`;
      })
      .join('')}</ol>
    <a class="falhas" href="/falhas" target="_blank">Painel de falhas ${ICONE.externo}</a>
  </nav>
  <main class="palco">
    <header class="cab"><h1>${esc(atual.nome)}</h1><p>${esc(atual.repo)}</p></header>
    ${espera.length ? (() => {
      const li = (i) => `<li>${link(i.url, `<span class="num">#${i.number}</span> ${esc(i.title)}`)}${i.destrava.length ? `<span class="destrava">destrava ${i.destrava.map((n) => `#${n}`).join(' ')}</span>` : ''}</li>`;
      const chave = espera.filter((i) => i.destrava.length), resto = espera.filter((i) => !i.destrava.length);
      return `<section class="com-voce"><h2>${chave.length ? `${chave.length} com você seguram os agentes` : `${espera.length} com você`}</h2>${chave.length ? `<ul>${chave.map(li).join('')}</ul>` : ''}${resto.length ? `<details${chave.length ? '' : ' open'}><summary>${chave.length ? `Mais ${resto.length} que não seguram nada` : 'Ver'}</summary><ul>${resto.map(li).join('')}</ul></details>` : ''}</section>`;
    })() : ''}
    ${atual.espinhas.map(espinha).join('') || '<p class="vazio">Nenhuma espinha aberta neste projeto.</p>'}
  </main>
</div>`;
}

const CSS = `
:root{color-scheme:dark;--fundo:#09090b;--fundo2:#111114;--linha:#26262b;--linha2:#33333a;--texto:#fafafa;--suave:#a1a1aa;--fraco:#71717a;--verde:#00bb7f;--verde-fundo:rgba(0,187,127,.12);--ambar:#f5b544;--ambar-fundo:rgba(245,181,68,.12);--vermelho:#f87171;--azul:#7aa7ff;
--s-integrada:#00bb7f;--s-pr:#7aa7ff;--s-andamento:#c084fc;--s-pronta:#e4e4e7;--s-bloqueada:#f5b544;--s-fora:#52525b;--s-espera:#f87171}
*{box-sizing:border-box}html{background:var(--fundo)}
body{margin:0;color:var(--texto);font:15px/1.5 'Geist',system-ui,sans-serif;font-feature-settings:'tnum' 1;-webkit-font-smoothing:antialiased;padding-bottom:96px}
::selection{background:var(--verde);color:#04130d}
a{color:inherit;text-decoration-color:var(--linha2);text-underline-offset:3px}a:hover{text-decoration-color:var(--verde)}
:focus-visible{outline:2px solid var(--verde);outline-offset:2px;border-radius:6px}
::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:var(--linha2);border-radius:999px;border:2px solid var(--fundo)}
h1,h2{font-family:'Overpass',sans-serif;font-weight:900;letter-spacing:-.02em;margin:0}
.proj,.meta,.legenda,.max span,.regua,.nums,.rodape,.sub,.n{font-family:'Geist Mono',monospace;font-size:12px;letter-spacing:.04em}
.proj{text-transform:uppercase;color:var(--suave)}
svg{width:14px;height:14px;flex:none}
.regua{display:inline-flex;align-items:center;gap:6px;color:var(--fraco)}
.regua .pontos{display:inline-flex;gap:3px}.regua i{width:7px;height:7px;border-radius:50%;border:1.5px solid var(--linha2)}.regua i.cheio{background:var(--verde);border-color:var(--verde)}
.regua.liberada{color:var(--verde)}
.rodar-grupo{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
.max{display:inline-flex;align-items:center;gap:6px;color:var(--fraco)}
select{background:var(--fundo2);color:var(--texto);border:1px solid var(--linha2);border-radius:999px;padding:4px 8px;font:inherit;font-size:13px}
button.rodar{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:999px;padding:8px 16px;background:var(--verde);color:#04130d;font:600 14px 'Geist',sans-serif;cursor:pointer;transition:transform .15s cubic-bezier(.16,1,.3,1),box-shadow .2s}
button.rodar:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 6px 18px -6px rgba(0,187,127,.6)}
button.rodar:disabled{background:transparent;color:var(--fraco);border:1px dashed var(--linha2);cursor:not-allowed}
button.rodar:disabled svg{display:none}
.compacto button.rodar{padding:6px 12px;font-size:13px}
i[class^="s-"]{display:inline-block;width:8px;height:8px;border-radius:2px}
${COLUNAS.map(([k]) => `.s-${k}{background:var(--s-${k})}`).join('')}.s-espera{background:var(--s-espera)}
.vivo{font-size:13px;color:var(--verde)}

/* A */
.A{max-width:1120px;margin:0 auto;padding:56px 32px}
.A .topo h1{font-size:56px;line-height:1}
.A .topo p{color:var(--suave);font-size:17px;margin:12px 0 28px;max-width:60ch}
.A .fila{list-style:none;margin:0;padding:0;border-top:1px solid var(--linha)}
.A .fila-item{display:grid;grid-template-columns:140px 1fr auto;gap:24px;align-items:baseline;padding:18px 4px;border-bottom:1px solid var(--linha)}
.A .chave .titulo{font-size:19px;font-weight:600;text-decoration:none}.A .chave .titulo:hover{color:var(--verde)}
.A .fila .titulo{text-decoration:none}
.A .fila-texto{display:flex;flex-direction:column;gap:2px}.A .meta{color:var(--fraco)}
.A .destrava{font-size:14px;color:var(--ambar);white-space:nowrap}.A .destrava b{font:900 22px 'Overpass';margin-right:4px}
.A .destrava.vazio{color:var(--fraco);font-size:13px}
.A .resto{margin:16px 0 0}.A .resto summary{cursor:pointer;color:var(--suave);padding:10px 4px}
.A h2{font-size:28px;margin:72px 0 14px}
.A .legenda{display:flex;gap:18px;color:var(--fraco);margin-bottom:12px}.A .legenda span{display:inline-flex;align-items:center;gap:6px}
.A .col-esp a{text-decoration:none;font-weight:500}.A .num{color:var(--fraco);font-family:'Geist Mono'}
.A .col-esp .vivo,.A .prfinal{display:block;margin-top:4px;font-size:13px}.A .prfinal{color:var(--azul)}
.A .col-barra{}.A .barra{display:flex;height:8px;border-radius:999px;overflow:hidden;background:var(--linha);gap:2px}.A .barra i{height:100%;border-radius:0}
.A .nums{display:block;color:var(--fraco);margin-top:8px}
.A .col-acao{text-align:right}

/* B */
.B{padding:28px 28px 0}
.B .topo{display:flex;align-items:center;gap:28px;margin-bottom:20px}.B .topo h1{font-size:32px}
.B .filtros{display:flex;gap:6px;flex-wrap:wrap}
.pilula{border:1px solid var(--linha2);background:transparent;color:var(--suave);border-radius:999px;padding:6px 14px;font:500 13px 'Geist';cursor:pointer}
.pilula.ativa{background:var(--texto);color:var(--fundo);border-color:var(--texto)}
.B .faixa{display:flex;gap:12px;overflow-x:auto;padding-bottom:12px;margin-bottom:20px}
.B .espinha-mini{flex:0 0 300px;display:flex;flex-direction:column;gap:10px;padding:14px 16px;border-radius:14px;background:var(--fundo2);border:1px solid var(--linha)}
.B .espinha-mini>div{display:flex;justify-content:space-between}.B .espinha-mini .titulo{text-decoration:none;font-weight:600;line-height:1.3}
.B .trilhos{display:grid;grid-template-columns:repeat(6,minmax(220px,1fr));gap:14px;overflow-x:auto;align-items:start}
.B .coluna h2{display:flex;align-items:center;gap:8px;font:600 14px 'Geist';letter-spacing:0;padding:0 4px 12px;position:sticky;top:0;background:var(--fundo)}
.B .coluna .n{margin-left:auto;color:var(--fraco)}
.B .coluna ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;max-height:calc(100vh - 330px);overflow-y:auto;padding-right:4px}
.B .cartao{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border-radius:12px;background:var(--fundo2);border:1px solid var(--linha);transition:border-color .15s}
.B .cartao:hover{border-color:var(--linha2)}.B .cartao .titulo{text-decoration:none;font-size:14px;line-height:1.35}
.B .cartao .rodape{color:var(--fraco)}.B .cartao .proj{font-size:11px}
.B .cartao.humano{background:linear-gradient(var(--fundo2),var(--fundo2)) padding-box,linear-gradient(135deg,rgba(248,113,113,.5),transparent 60%) border-box;border:1px solid transparent}
.B .cartao.humano b{color:var(--ambar);font-weight:600}
.B .c-integrada .cartao{opacity:.55}
.B .vazia{color:var(--fraco);font-size:13px;padding:8px 4px}
.B [hidden]{display:none!important}

/* C */
.C{display:grid;grid-template-columns:280px 1fr;min-height:100vh;background-image:radial-gradient(rgba(255,255,255,.05) 1px,transparent 1px);background-size:22px 22px}
.C .trilha-lateral{border-right:1px solid var(--linha);padding:28px 16px;background:rgba(9,9,11,.92);position:sticky;top:0;height:100vh;display:flex;flex-direction:column}
.C .marca{font:900 22px 'Overpass';margin:0 12px 24px}
.C .trilha-lateral ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.C .trilha-lateral a{display:flex;flex-direction:column;gap:4px;padding:12px;border-radius:12px;text-decoration:none}
.C .trilha-lateral a:hover{background:var(--fundo2)}
.C .trilha-lateral a[aria-current]{background:var(--fundo2);box-shadow:inset 0 0 0 1px var(--linha2)}
.C .nome{font-weight:600;font-size:16px}.C .sub{color:var(--fraco)}.C .sub b{color:var(--ambar);font-weight:500}
.C .falhas{margin-top:auto;display:inline-flex;gap:6px;align-items:center;color:var(--suave);padding:12px;text-decoration:none}
.C .palco{padding:48px 56px;max-width:1100px}
.C .cab h1{font-size:64px;line-height:1}.C .cab p{color:var(--fraco);font-family:'Geist Mono';margin:8px 0 36px}
.C .com-voce{border:1px solid rgba(245,181,68,.35);background:var(--ambar-fundo);border-radius:16px;padding:18px 22px;margin-bottom:36px}
.C .com-voce h2{font:600 14px 'Geist';color:var(--ambar);margin-bottom:8px;letter-spacing:0}
.C .com-voce ul{list-style:none;margin:0;padding:0}.C .com-voce li{display:flex;justify-content:space-between;gap:16px;padding:6px 0}
.C .com-voce a{text-decoration:none}.C .num{color:var(--fraco);font-family:'Geist Mono'}.C .destrava{color:var(--ambar);font-size:13px;white-space:nowrap}
.C .esp{padding:28px 0;border-top:1px solid var(--linha)}
.C .esp>header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-bottom:22px}
.C .esp h2{font-size:24px;line-height:1.2}.C .esp h2 a{text-decoration:none}.C .meta{color:var(--fraco);margin:6px 0 0}
.C .vivo{display:flex;align-items:center;gap:8px;margin:-8px 0 18px}
.C .trilho{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;position:relative}
.C .trilho::before{content:'';position:absolute;left:7px;top:12px;bottom:12px;width:2px;background:var(--linha)}
.C .no a{display:flex;gap:16px;align-items:flex-start;padding:7px 0;text-decoration:none;position:relative}
.C .bolinha{width:16px;height:16px;border-radius:50%;flex:none;margin-top:3px;border:3px solid var(--fundo);box-shadow:0 0 0 1.5px var(--cor)}
${COLUNAS.map(([k]) => `.C .no.s-${k}{background:none;--cor:var(--s-${k})}`).join('')}
.C .no.s-integrada .bolinha{background:var(--cor)}.C .no.s-pr .bolinha,.C .no.s-andamento .bolinha{background:var(--cor)}
.C .no.s-integrada .rotulo{color:var(--suave)}
.C .rotulo em{display:block;font-style:normal;font:12px 'Geist Mono';color:var(--cor);margin-top:2px}
.C .no a:hover .rotulo b{color:var(--verde)}

.parado{display:inline-flex;align-items:center;gap:8px;color:var(--fraco);font-size:13px;white-space:nowrap}
.pulso{width:8px;height:8px;border-radius:50%;background:var(--verde);box-shadow:0 0 0 0 rgba(0,187,127,.6);animation:pulso 1.8s cubic-bezier(.16,1,.3,1) infinite}
@keyframes pulso{to{box-shadow:0 0 0 10px rgba(0,187,127,0)}}
.A .grupo{border-top:1px solid var(--linha2);padding-top:18px;margin-top:10px}
.A .grupo>header{display:flex;align-items:center;gap:14px;margin-bottom:4px}.A .grupo>header b{font:900 20px 'Overpass'}
.A .linha{display:grid;grid-template-columns:minmax(0,1fr) 300px 170px;gap:28px;align-items:start;padding:14px 0;border-bottom:1px solid var(--linha)}
.A .linha:last-child{border-bottom:0}
@media (max-width:900px){.A .linha{grid-template-columns:1fr;gap:10px}.A .col-acao{text-align:left}.A{padding:40px 20px}.A .topo h1{font-size:44px}.A .fila-item{grid-template-columns:1fr;gap:6px}}
.C .com-voce details summary{cursor:pointer;color:var(--suave);font-size:14px;padding:8px 0 0}
.C .falhas{white-space:nowrap}
@media (max-width:900px){.C{grid-template-columns:220px 1fr}.C .palco{padding:32px 24px}.C .cab h1{font-size:44px}.C .esp>header{flex-direction:column}}
/* barra do protótipo */
.proto{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:6px;border-radius:999px;background:#fafafa;color:#09090b;box-shadow:0 12px 32px -8px rgba(0,0,0,.6);font:500 13px 'Geist';z-index:10}
.proto a{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;text-decoration:none}.proto a:hover{background:#e4e4e7}
.proto span{padding:0 10px;white-space:nowrap}.proto b{font-family:'Geist Mono'}
dialog{border:1px solid var(--linha2);border-radius:18px;background:var(--fundo2);color:var(--texto);max-width:520px;padding:24px}
dialog::backdrop{background:rgba(0,0,0,.6);backdrop-filter:blur(2px)}
dialog menu{display:flex;justify-content:flex-end;gap:8px;padding:0;margin:20px 0 0}
dialog button{border-radius:999px;padding:8px 16px;font:600 14px 'Geist';cursor:pointer;border:1px solid var(--linha2);background:transparent;color:var(--texto)}
dialog button[value=sim]{background:var(--verde);border-color:var(--verde);color:#04130d}
#aviso{position:fixed;top:20px;left:50%;transform:translateX(-50%);background:var(--fundo2);border:1px solid var(--linha2);padding:10px 16px;border-radius:12px;display:none}
`;

export function gerarPrototipo(projetos, token, { variante = 'A', projeto, reguas = {}, meta = 3 } = {}) {
  const i = Math.max(0, VARIANTES.findIndex(([k]) => k === variante));
  const [k, nome] = VARIANTES[i];
  const ir = (d) => `?variante=${VARIANTES[(i + d + VARIANTES.length) % VARIANTES.length][0]}`;
  const corpo = { A: varianteA, B: varianteB, C: varianteC }[k](projetos, { reguas, meta, projeto });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Quadro — protótipo ${k}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&family=Overpass:wght@900&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
${corpo}
<div class="proto" role="navigation" aria-label="Variantes do protótipo"><a href="${ir(-1)}" aria-label="Variante anterior">${ICONE.anterior}</a><span><b>${k}</b> — ${esc(nome)}</span><a href="${ir(1)}" aria-label="Próxima variante">${ICONE.proximo}</a></div>
<dialog id="confirmar"><form method="dialog"><p id="texto"></p><menu><button value="nao">Cancelar</button><button value="sim">Abrir coordenador</button></menu></form></dialog>
<div id="aviso" role="status"></div>
<script>
  const TOKEN = ${JSON.stringify(token)};
  addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select,[contenteditable]')) return;
    if (e.key === 'ArrowLeft') location.search = ${JSON.stringify(ir(-1))};
    if (e.key === 'ArrowRight') location.search = ${JSON.stringify(ir(1))};
  });
  for (const b of document.querySelectorAll('.filtros .pilula')) b.onclick = () => {
    document.querySelectorAll('.filtros .pilula').forEach((x) => x.classList.toggle('ativa', x === b));
    const f = b.dataset.filtro;
    document.querySelectorAll('[data-proj]').forEach((el) => (el.hidden = f !== 'todos' && el.dataset.proj !== f));
    document.querySelectorAll('.coluna').forEach((c) => (c.querySelector('.n').textContent = c.querySelectorAll('.cartao:not([hidden])').length));
  };
  const dlg = document.getElementById('confirmar');
  const aviso = (t) => { const a = document.getElementById('aviso'); a.textContent = t; a.style.display = 'block'; setTimeout(() => (a.style.display = 'none'), 8000); };
  for (const b of document.querySelectorAll('button.rodar')) b.onclick = () => {
    const max = b.parentElement.querySelector('select').value;
    document.getElementById('texto').textContent = 'Abrir o coordenador no Orca com /run-spine ' + b.dataset.n + ' --max ' + max + ' em ' + b.dataset.repo + '? Espinha: "' + b.dataset.titulo + '". ' + b.dataset.prontas + ' de ' + b.dataset.total + ' sub-issues prontas. Ele abre worktrees e agentes e termina num PR para a main, sem merge.';
    dlg.returnValue = '';
    dlg.onclose = async () => {
      if (dlg.returnValue !== 'sim') return;
      b.disabled = true;
      const r = await fetch('/rodar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-quadro-token': TOKEN }, body: JSON.stringify({ repo: b.dataset.repo, n: Number(b.dataset.n), max: Number(max) }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { aviso('Coordenador aberto no Orca.'); setTimeout(() => location.reload(), 3000); } else { aviso('Não abriu: ' + (j.erro || r.status)); b.disabled = false; }
    };
    dlg.showModal();
  };
</script></body></html>`;
}
