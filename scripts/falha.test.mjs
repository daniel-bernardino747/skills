import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contar, gerarPainel, ler, paresParecidos, parecidas } from './falha.mjs';

const SCRIPT = fileURLToPath(new URL('./falha.mjs', import.meta.url));

function rodar(arquivo, ...args) {
  return execFileSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, FALHAS_MD: arquivo },
  });
}

const registro = (chave, prova = 'https://github.com/x/y/actions/runs/1') => [
  'registrar', '--repo', 'meu-app', '--tarefa', '#12 Exportar | relatório', '--chave', chave,
  '--o-que', 'o control quebrou', '--prova', prova,
];

test('registra, conta e avisa na segunda vez da mesma chave', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'falhas-'));
  const arquivo = join(pasta, 'falhas.md');
  try {
    assert.match(rodar(arquivo, ...registro('seletor-por-texto')), /1ª vez/);
    const segunda = rodar(arquivo, ...registro('seletor-por-texto'));
    assert.match(segunda, /2ª vez/);
    assert.match(segunda, /Leve ao usuário/);

    const tabelas = ler(readFileSync(arquivo, 'utf8'));
    assert.equal(tabelas.ocorrencias.length, 2);
    assert.equal(tabelas.ocorrencias[0].tarefa, '#12 Exportar | relatório', 'a barra dentro da célula sobrevive');
    assert.deepEqual(contar(tabelas), [{ chave: 'seletor-por-texto', vezes: 2, promovida: false }]);

    rodar(arquivo, 'promover', '--chave', 'seletor-por-texto', '--regra', 'control: getByRole');
    assert.match(rodar(arquivo, ...registro('seletor-por-texto')), /já foi promovida e voltou/);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('sugere a chave existente quando a nova é parecida', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'falhas-'));
  const arquivo = join(pasta, 'falhas.md');
  try {
    rodar(arquivo, ...registro('migracao-esquecida'));
    assert.match(rodar(arquivo, ...registro('migracao-esquecidas')), /parecidas já usadas: migracao-esquecida/);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('recusa chave fora do formato', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'falhas-'));
  try {
    assert.throws(() => rodar(join(pasta, 'falhas.md'), ...registro('Seletor Por Texto')), /kebab-case/);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('parecidas: grafia próxima ou palavras em comum, não chaves diferentes', () => {
  assert.ok(parecidas('ci-vermelha-lint', 'ci-vermelha-lnt'));
  assert.ok(parecidas('seletor-por-texto', 'seletor-texto-solto'));
  assert.ok(!parecidas('seletor-por-texto', 'migracao-esquecida'));
  assert.deepEqual(paresParecidos(['a-b-c', 'migracao-esquecida', 'migracao-esquecidas']), [
    ['migracao-esquecida', 'migracao-esquecidas'],
  ]);
});

test('corrigir liga a correção à ocorrência pelo número', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'falhas-'));
  const arquivo = join(pasta, 'falhas.md');
  try {
    assert.match(rodar(arquivo, ...registro('ci-vermelha')), /registrada #1/);
    assert.match(rodar(arquivo, ...registro('migracao-colidiu')), /registrada #2/);
    rodar(arquivo, 'corrigir', '--id', '2', '--como', 'renumerou a migração', '--link', 'https://github.com/x/y/pull/3');
    assert.throws(() => rodar(arquivo, 'corrigir', '--id', '9', '--como', 'x', '--link', 'y'), /Não há ocorrência #9/);
    rodar(arquivo, 'corrigir', '--id', '2', '--link', 'https://github.com/x/y/commit/abc', '--atualizar');

    const { ocorrencias, correcoes } = ler(readFileSync(arquivo, 'utf8'));
    assert.deepEqual(ocorrencias.map((o) => o.id), [1, 2]);
    assert.deepEqual(correcoes, [{ id: 2, data: correcoes[0].data, como: 'renumerou a migração', link: 'https://github.com/x/y/commit/abc' }]);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('painel: por projeto, com estado, decisão pendente e texto escapado', () => {
  const html = gerarPainel({
    ocorrencias: [
      { id: 1, data: '2026-12-01', repo: 'app-a', tarefa: '#1 <script>', chave: 'ci-vermelha', oQue: 'quebrou', prova: 'https://x/1' },
      { id: 2, data: '2026-12-02', repo: 'app-a', tarefa: '#2', chave: 'ci-vermelha', oQue: 'de novo', prova: 'https://x/2' },
      { id: 3, data: '2026-12-03', repo: 'app-b', tarefa: '#3', chave: 'lint', oQue: 'x', prova: 'javascript:alert(1)' },
      { id: 4, data: '2026-12-09', repo: 'app-b', tarefa: '#4', chave: 'lint', oQue: 'voltou', prova: 'https://x/4' },
    ],
    correcoes: [{ id: 1, data: '2026-12-01', como: 'corrigiu o teste', link: 'https://x/pr/1' }],
    promovidas: [{ chave: 'lint', data: '2026-12-05', regra: 'oxlint no pre-commit' }],
  });
  assert.match(html, /<h2>app-a <small>2 ocorrência\(s\), 1 aberta\(s\)/);
  assert.match(html, /<h2>app-b /);
  assert.match(html, /corrigiu o teste/);
  assert.match(html, /<code>ci-vermelha<\/code> apareceu 2 vezes/);
  assert.match(html, /<code>lint<\/code> virou regra \(oxlint no pre-commit\) e voltou/);
  assert.match(html, /#1 &lt;script&gt;/);
  assert.ok(!html.includes('href="javascript:'), 'só links http viram link');
  const semCommit = gerarPainel({
    ocorrencias: [{ id: 1, data: '2026-12-01', repo: 'a', tarefa: '#1', chave: 'x', oQue: 'y', prova: 'https://x' }],
    correcoes: [{ id: 1, data: '2026-12-01', como: 'z', link: 'src/a.ts' }],
    promovidas: [],
  });
  assert.match(semCommit, /falta o commit/);
  assert.match(semCommit, /corrigidas, 1 sem commit/);
});
