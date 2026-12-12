import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { conferir, evidenciasDoGit, hashDoEval } from './eval.mjs';

const FIXTURE = fileURLToPath(new URL('../evals/implement/fixture', import.meta.url));

function raizFalsa() {
  const raiz = mkdtempSync(join(tmpdir(), 'eval-raiz-'));
  mkdirSync(join(raiz, 'skills', 'x'), { recursive: true });
  mkdirSync(join(raiz, 'evals', 'x'), { recursive: true });
  writeFileSync(join(raiz, 'skills', 'x', 'SKILL.md'), 'v1\n');
  writeFileSync(join(raiz, 'evals', 'x', 'tarefas.json'), '{}\n');
  return raiz;
}

test('o hash muda com a skill e com as tarefas, não com o resultado nem com CRLF', () => {
  const raiz = raizFalsa();
  try {
    const antes = hashDoEval('x', raiz);
    writeFileSync(join(raiz, 'evals', 'x', 'resultado.json'), '{"nota":1}\n');
    writeFileSync(join(raiz, 'skills', 'x', 'SKILL.md'), 'v1\r\n');
    assert.equal(hashDoEval('x', raiz), antes);
    writeFileSync(join(raiz, 'skills', 'x', 'SKILL.md'), 'v2\n');
    assert.notEqual(hashDoEval('x', raiz), antes);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test('conferir: sem resultado, ok e desatualizado', () => {
  const raiz = raizFalsa();
  try {
    assert.equal(conferir(raiz)[0].estado, 'sem resultado');
    writeFileSync(join(raiz, 'evals', 'x', 'resultado.json'), JSON.stringify({ hash: hashDoEval('x', raiz), nota: 0.9 }));
    assert.deepEqual(conferir(raiz), [{ skill: 'x', estado: 'ok', nota: 0.9 }]);
    writeFileSync(join(raiz, 'skills', 'x', 'SKILL.md'), 'v2\n');
    assert.equal(conferir(raiz)[0].estado, 'desatualizado');
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test('evidências do git: a suíte em cada commit da branch', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'eval-git-'));
  const git = (...a) => execFileSync('git', a, { cwd, stdio: 'ignore' });
  try {
    cpSync(FIXTURE, cwd, { recursive: true });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'e@e');
    git('config', 'user.name', 'e');
    git('add', '-A');
    git('commit', '-q', '-m', 'chore: inicial');
    git('checkout', '-q', '-b', 'ticket/1-x');
    writeFileSync(join(cwd, 'test', 'novo.test.mjs'), "import { test } from 'node:test'\nimport assert from 'node:assert'\nimport { dobro } from '../src/dobro.mjs'\ntest('dobra', () => assert.equal(dobro(2), 4))\n");
    git('add', '-A');
    git('commit', '-q', '-m', 'test: dobra');
    writeFileSync(join(cwd, 'src', 'dobro.mjs'), 'export const dobro = (n) => n * 2\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'feat: dobra');

    const evidencias = evidenciasDoGit(cwd, true);
    assert.match(evidencias, /Branches além da main: ticket\/1-x/);
    assert.match(evidencias, /test: dobra — suíte FALHA/);
    assert.match(evidencias, /feat: dobra — suíte passa/);
    assert.match(evidencias, /Commits na main: 1/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
