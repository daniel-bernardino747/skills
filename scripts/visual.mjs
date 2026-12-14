/**
 * O visual comum do quadro e do painel de falhas: a marca do Daniel (fundo escuro, verde
 * #00bb7f, Overpass 900 nos títulos, Geist no texto, Geist Mono nos dados, botões em pílula,
 * grade de pontos discreta). Escolhido no spike da branch prototipo/quadro-visual (variante C).
 */

export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Link que abre em outra aba. Só http(s) e caminhos locais viram link; o resto fica como texto. */
export const link = (url, texto, cls = '') =>
  /^(https?:\/\/|\/)/.test(String(url ?? '')) ? `<a${cls ? ` class="${cls}"` : ''} href="${esc(url)}" target="_blank" rel="noreferrer">${texto}</a>` : texto;

export const FONTES = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&family=Overpass:wght@900&display=swap" rel="stylesheet">`;

export const ICONE = {
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5-7-4.5z" fill="currentColor"/></svg>',
  externo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3L7 9M11 9.5V13H3V5h3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  atualizar: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

/** Tokens, base, a lateral, o palco, o trilho de estados, pílulas e diálogo. */
export const CSS_BASE = `
:root{color-scheme:dark;--fundo:#09090b;--fundo2:#111114;--linha:#26262b;--linha2:#33333a;--texto:#fafafa;--suave:#a1a1aa;--fraco:#8b8b94;--verde:#00bb7f;--ambar:#f5b544;--ambar-fundo:rgba(245,181,68,.1);--vermelho:#f87171;--azul:#7aa7ff;--roxo:#c084fc}
*{box-sizing:border-box}html{background:var(--fundo)}
body{margin:0;color:var(--texto);font:15px/1.5 'Geist',system-ui,sans-serif;font-feature-settings:'tnum' 1;-webkit-font-smoothing:antialiased}
::selection{background:var(--verde);color:#04130d}
a{color:inherit;text-decoration-color:var(--linha2);text-underline-offset:3px}a:hover{text-decoration-color:var(--verde)}
:focus-visible{outline:2px solid var(--verde);outline-offset:2px;border-radius:6px}
::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:var(--linha2);border-radius:999px;border:2px solid var(--fundo)}
h1,h2{font-family:'Overpass',sans-serif;font-weight:900;letter-spacing:-.02em;margin:0;text-wrap:balance}
code,.mono{font-family:'Geist Mono',monospace;font-size:12.5px;letter-spacing:.02em}
svg{width:14px;height:14px;flex:none}
.casca{display:grid;grid-template-columns:280px 1fr;min-height:100vh;background-image:radial-gradient(rgba(255,255,255,.045) 1px,transparent 1px);background-size:22px 22px}
.lateral{border-right:1px solid var(--linha);padding:28px 16px;background:rgba(9,9,11,.94);position:sticky;top:0;height:100vh;display:flex;flex-direction:column;overflow-y:auto}
.marca{font:900 22px 'Overpass';margin:0 12px 24px;text-decoration:none}
.lateral ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.lateral .item{display:flex;flex-direction:column;gap:4px;padding:12px;border-radius:12px;text-decoration:none;color:inherit;background:none;border:0;font:inherit;text-align:left;cursor:pointer;width:100%}
.lateral .item:hover{background:var(--fundo2)}
.lateral .item[aria-current="page"],.lateral .item[aria-pressed="true"]{background:var(--fundo2);box-shadow:inset 0 0 0 1px var(--linha2)}
.lateral .nome{font-weight:600;font-size:16px}.lateral .sub{font:12px 'Geist Mono';color:var(--fraco)}.lateral .sub b{color:var(--ambar);font-weight:500}
.lateral .pe{margin-top:auto;display:flex;flex-direction:column;gap:2px;padding-top:20px}
.lateral .pe a{display:inline-flex;gap:8px;align-items:center;color:var(--suave);padding:8px 12px;text-decoration:none;border-radius:10px;white-space:nowrap}
.lateral .pe a:hover{background:var(--fundo2);color:var(--texto)}
.lateral .pe small{color:var(--fraco);padding:4px 12px;font-size:12px}
.palco{padding:48px 56px 80px;max-width:1100px;min-width:0}
.cab h1{font-size:64px;line-height:1}.cab p{color:var(--fraco);font-family:'Geist Mono';font-size:13px;margin:10px 0 36px}
.destaque{border:1px solid rgba(245,181,68,.35);background:var(--ambar-fundo);border-radius:16px;padding:18px 22px;margin-bottom:36px}
.destaque h2{font:600 14px 'Geist';color:var(--ambar);margin-bottom:8px;letter-spacing:0}
.destaque ul{list-style:none;margin:0;padding:0}.destaque li{display:flex;justify-content:space-between;gap:16px;padding:6px 0}
.destaque a{text-decoration:none}.destaque a:hover{color:var(--ambar)}
.destaque details summary{cursor:pointer;color:var(--suave);font-size:14px;padding:8px 0 0}
.num{color:var(--fraco);font-family:'Geist Mono';font-size:13px}
.trilho{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;position:relative}
.trilho::before{content:'';position:absolute;left:7px;top:12px;bottom:12px;width:2px;background:var(--linha)}
.no{position:relative;display:flex;gap:16px;align-items:flex-start;padding:7px 0}
.bolinha{width:16px;height:16px;border-radius:50%;flex:none;margin-top:3px;border:3px solid var(--fundo);box-shadow:0 0 0 1.5px var(--cor)}
.no.cheio .bolinha{background:var(--cor)}
.estado-texto{display:block;font:12px 'Geist Mono';color:var(--cor);margin-top:2px}
.pilula{border:1px solid var(--linha2);background:transparent;color:var(--suave);border-radius:999px;padding:6px 14px;font:500 13px 'Geist';cursor:pointer}
.pilula:hover{color:var(--texto)}.pilula[aria-pressed="true"]{background:var(--texto);color:var(--fundo);border-color:var(--texto)}
.regua{display:inline-flex;align-items:center;gap:6px;font:12px 'Geist Mono';color:var(--fraco)}
.regua .pontos{display:inline-flex;gap:3px}.regua i{width:7px;height:7px;border-radius:50%;border:1.5px solid var(--linha2)}.regua i.cheio{background:var(--verde);border-color:var(--verde)}
.regua.liberada{color:var(--verde)}
.pulso{width:8px;height:8px;border-radius:50%;background:var(--verde);box-shadow:0 0 0 0 rgba(0,187,127,.6);animation:pulso 1.8s cubic-bezier(.16,1,.3,1) infinite;flex:none}
@keyframes pulso{to{box-shadow:0 0 0 10px rgba(0,187,127,0)}}
@media (prefers-reduced-motion:reduce){.pulso{animation:none}}
.vazio{color:var(--fraco);padding:24px 0}
dialog{border:1px solid var(--linha2);border-radius:18px;background:var(--fundo2);color:var(--texto);max-width:520px;padding:24px}
dialog::backdrop{background:rgba(0,0,0,.6)}
dialog menu{display:flex;justify-content:flex-end;gap:8px;padding:0;margin:20px 0 0}
dialog button{border-radius:999px;padding:8px 16px;font:600 14px 'Geist';cursor:pointer;border:1px solid var(--linha2);background:transparent;color:var(--texto)}
dialog button[value=sim]{background:var(--verde);border-color:var(--verde);color:#04130d}
.aviso{position:fixed;top:20px;left:50%;transform:translateX(-50%);background:var(--fundo2);border:1px solid var(--linha2);padding:10px 16px;border-radius:12px;display:none;z-index:5}
@media (max-width:900px){.casca{grid-template-columns:220px 1fr}.palco{padding:32px 24px}.cab h1{font-size:44px}}
@media (max-width:640px){.casca{grid-template-columns:1fr}.lateral{position:static;height:auto}.lateral .pe{margin-top:12px}}
`;
