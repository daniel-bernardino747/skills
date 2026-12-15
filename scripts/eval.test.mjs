import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JUIZ, NOTA_MINIMA, REPETICOES, combinarRodadas, conferir, descreverUso, diferencaDeUso, interpretarUso, evidenciasDoGit, hashDoEval } from './eval.mjs';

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

test('conferir: sem resultado, ok, juiz antigo, poucas rodadas, nota baixa e desatualizado', () => {
  const raiz = raizFalsa();
  const gravar = (extra) => writeFileSync(join(raiz, 'evals', 'x', 'resultado.json'), JSON.stringify({ hash: hashDoEval('x', raiz), juiz: JUIZ, repeticoes: REPETICOES, nota: 0.9, ...extra }));
  try {
    assert.equal(conferir(raiz)[0].estado, 'sem resultado');
    gravar({});
    assert.deepEqual(conferir(raiz), [{ skill: 'x', estado: 'ok', nota: 0.9 }]);
    gravar({ juiz: 'claude-sonnet-5-5' });
    assert.match(conferir(raiz)[0].estado, /julgado por claude-sonnet-5-5/);
    gravar({ repeticoes: 1 });
    assert.match(conferir(raiz)[0].estado, /1 rodada/);
    gravar({ nota: 0.89 });
    assert.equal(conferir(raiz)[0].estado, `nota abaixo de ${NOTA_MINIMA}`);
    gravar({});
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

test('combinarRodadas: nota média e critérios instáveis', () => {
  const rodada = (nota, passou) => ({ id: 't', nota, custoUsd: 1, criterios: passou.map((p, i) => ({ criterio: `c${i}`, passou: p, evidencia: '' })) });
  const r = combinarRodadas([rodada(1, [true, true]), rodada(0.5, [true, false])]);
  assert.equal(r.nota, 0.75);
  assert.equal(r.custoUsd, 2);
  assert.deepEqual(r.instaveis, ['c1']);
  assert.deepEqual(r.rodadas.map((x) => x.nota), [1, 0.5]);
});

test('uso da assinatura: lê o /usage e mede a diferença', () => {
  const ler = (s, w, f) => interpretarUso(`Current session: ${s}% used · x\nCurrent week (all models): ${w}% used\nCurrent week (Fable): ${f}% used`);
  assert.deepEqual(ler(35, 5, 1), { sessao: 35, semana: 5, fable: 1 });
  assert.equal(interpretarUso('Erro qualquer'), null);
  const d = diferencaDeUso(ler(35, 5, 1), ler(47, 6, 1));
  assert.deepEqual([d.sessao, d.semana, d.fable, d.janelaRenovou], [12, 1, 0, false]);
  assert.match(descreverUso(d), /janela de 5h \+12 pontos \(35% → 47%\), semana \+1 ponto \(5% → 6%\), Fable menos de 1 ponto/);
  assert.match(descreverUso(diferencaDeUso(ler(90, 5, 1), ler(3, 6, 1))), /renovou no meio/);
});
