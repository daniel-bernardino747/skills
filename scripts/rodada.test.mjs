import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ler, regua } from './rodada.mjs';

const SCRIPT = fileURLToPath(new URL('./rodada.mjs', import.meta.url));
const rodar = (arquivo, ...args) => execFileSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, RODADAS_MD: arquivo } });
const rodada = (limpa, falhas = '0') => ['registrar', '--repo', 'app', '--espinha', '#1 Algo | outro', '--pr', 'https://x/pr/2', '--integradas', '3', '--pendentes', '0', '--falhas', falhas, '--limpa', limpa];

test('registra e conta as limpas seguidas, zerando numa rodada suja', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'rodadas-'));
  const arquivo = join(pasta, 'rodadas.md');
  try {
    assert.match(rodar(arquivo, ...rodada('sim')), /1 de 3 limpas seguidas/);
    assert.match(rodar(arquivo, ...rodada('nao', '1')), /0 de 3/);
    rodar(arquivo, ...rodada('sim'));
    rodar(arquivo, ...rodada('sim'));
    assert.match(rodar(arquivo, ...rodada('sim')), /3 de 3 limpas seguidas — liberada/);
    const rs = ler(readFileSync(arquivo, 'utf8'));
    assert.equal(rs.length, 5);
    assert.equal(rs[0].espinha, '#1 Algo | outro');
    assert.deepEqual({ ...regua(rs).app, ultima: undefined }, { total: 5, seguidas: 3, liberada: true, ultima: undefined });
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('recusa rodada limpa com falha registrada', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'rodadas-'));
  try {
    assert.throws(() => rodar(join(pasta, 'r.md'), ...rodada('sim', '2')), /não é limpa/);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});
