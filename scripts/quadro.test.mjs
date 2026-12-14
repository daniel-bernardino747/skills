import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { acharPerfis, bloqueios, classificar, esperaVoce, gerarQuadro, lerPerfil } from './quadro.mjs';

test('lerPerfil tira repo, clone e o máximo de worktrees', () => {
  const p = lerPerfil('- **Repo:** `dono/app` (público)\n- **Clone:** `C:/x/app`. Nunca o outro\n\n- **No máximo 2 worktrees,** se o usuário');
  assert.deepEqual(p, { repo: 'dono/app', clone: 'C:/x/app', maxPadrao: 2 });
  assert.equal(lerPerfil('- **Repo:** `a/b`').maxPadrao, 3);
});

test('acharPerfis acha os perfis de ~/Code e pula o sandbox do eval', () => {
  const code = mkdtempSync(join(tmpdir(), 'quadro-'));
  try {
    for (const [nome, sandbox] of [['app', false], ['eval', true]]) {
      mkdirSync(join(code, nome, 'docs', 'agents'), { recursive: true });
      writeFileSync(join(code, nome, 'docs', 'agents', 'run-spine.md'), `- **Repo:** \`dono/${nome}\`\n- **Clone:** \`${join(code, nome).replaceAll('\\', '/')}\``);
      if (sandbox) writeFileSync(join(code, nome, '.eval-sandbox'), '');
    }
    assert.deepEqual(acharPerfis(code).map((p) => p.repo), ['dono/app']);
  } finally {
    rmSync(code, { recursive: true, force: true });
  }
});

test('bloqueios lê a linha Blocked by', () => {
  assert.deepEqual(bloqueios('Algo\n\nBlocked by: #12, #14\n'), [12, 14]);
  assert.deepEqual(bloqueios('**Blocked by:** #3'), [3]);
  assert.deepEqual(bloqueios('sem bloqueio'), []);
});

test('classificar põe cada sub-issue na coluna certa', () => {
  const ctx = { prs: [{ issue: 5, state: 'OPEN' }], worktrees: [{ issue: 6 }], abertas: new Set([7, 8]) };
  const sub = (number, extra = {}) => ({ number, state: 'OPEN', labels: [], body: '', ...extra });
  assert.equal(classificar(sub(1, { state: 'CLOSED' }), ctx), 'integrada');
  assert.equal(classificar(sub(2, { labels: ['ready-for-human'] }), ctx), 'fora');
  assert.equal(classificar(sub(5), ctx), 'pr');
  assert.equal(classificar(sub(6), ctx), 'andamento');
  assert.equal(classificar(sub(8, { body: 'Blocked by: #7' }), ctx), 'bloqueada');
  assert.equal(classificar(sub(9, { body: 'Blocked by: #1' }), ctx), 'pronta');
});

test('gerarQuadro: botão só com sub-issue pronta e sem coordenador, e texto escapado', () => {
  const vazio = () => ({ pronta: [], bloqueada: [], andamento: [], pr: [], integrada: [], fora: [] });
  const html = gerarQuadro(
    [{ nome: 'app', repo: 'dono/app', maxPadrao: 2, espinhas: [
      { number: 1, title: '<b>um</b>', url: 'https://x/1', total: 1, coordenador: null, prFinal: null, colunas: { ...vazio(), pronta: [{ number: 2, title: 'a', url: 'https://x/2', pr: null, bloqueios: [] }] } },
      { number: 3, title: 'tres', url: 'https://x/3', total: 1, coordenador: 'C:/w', prFinal: null, colunas: { ...vazio(), andamento: [{ number: 4, title: 'b', url: 'https://x/4', pr: null, bloqueios: [] }] } },
    ] }],
    'tok',
  );
  assert.match(html, /&lt;b&gt;um&lt;\/b&gt;/);
  assert.match(html, /data-n="1" [^>]*data-prontas="1"[^>]*>.*Rodar espinha/);
  assert.doesNotMatch(html, /data-n="3"/);
  assert.match(html, /Coordenador rodando/);
  assert.match(html, /<option selected>2<\/option>/);
});

test('esperaVoce junta as issues do usuário com a espinha e o que cada uma destrava', () => {
  const vazio = () => ({ pronta: [], bloqueada: [], andamento: [], pr: [], integrada: [], fora: [] });
  const espinhas = [{ number: 10, colunas: { ...vazio(), fora: [{ number: 11 }], bloqueada: [{ number: 12, bloqueios: [11] }, { number: 13, bloqueios: [11, 99] }] } }];
  const r = esperaVoce(espinhas, [{ number: 20, title: 'solta', url: 'u', label: 'needs-info' }, { number: 11, title: 'chave', url: 'u', label: 'ready-for-human' }]);
  assert.deepEqual(r.map((i) => [i.number, i.espinha, i.destrava]), [[11, 10, [12, 13]], [20, null, []]]);
});
