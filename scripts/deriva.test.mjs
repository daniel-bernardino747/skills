import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checarRepo, versaoDeclarada, versoesAtuais } from './deriva.mjs';

const atuais = { 'issue-tracker': 2, 'triage-labels': 1, domain: 1, team: 1 };
const curto = (topico, v) => `conventions: ${topico}@v${v}\n\n# Algo\n`;

test('lê as versões da tabela da skill conventions real', () => {
  const skill = readFileSync(new URL('../skills/conventions/SKILL.md', import.meta.url), 'utf8');
  const v = versoesAtuais(skill);
  assert.deepEqual(Object.keys(v).sort(), ['domain', 'issue-tracker', 'team', 'triage-labels']);
});

test('versão declarada exige o tópico certo na primeira linha', () => {
  assert.equal(versaoDeclarada('\r\nconventions: team@v3\r\n', 'team'), 3);
  assert.equal(versaoDeclarada('conventions: team@v3', 'domain'), null);
  assert.equal(versaoDeclarada('# Issue tracker: GitHub\n', 'issue-tracker'), null);
});

test('repositório em dia não tem problema', () => {
  const arquivos = {
    'issue-tracker.md': curto('issue-tracker', 2),
    'domain.md': curto('domain', 1),
    'team.md': curto('team', 1),
    'write-specs.md': 'arquivo próprio do repositório',
  };
  assert.deepEqual(checarRepo(arquivos, atuais), []);
});

test('aponta cópia antiga, versão atrasada e tópico obrigatório ausente', () => {
  const arquivos = {
    'issue-tracker.md': curto('issue-tracker', 1),
    'triage-labels.md': '# Triage Labels\n',
  };
  assert.deepEqual(checarRepo(arquivos, atuais), [
    { topico: 'issue-tracker', estado: 'v1 → v2' },
    { topico: 'triage-labels', estado: 'sem marcador' },
    { topico: 'domain', estado: 'falta' },
    { topico: 'team', estado: 'falta' },
  ]);
});
