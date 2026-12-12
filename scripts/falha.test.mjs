import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contar, ler, paresParecidos, parecidas } from './falha.mjs';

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
