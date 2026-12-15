#!/usr/bin/env node
/**
 * Eval das skills centrais. Cada skill avaliada tem `evals/<skill>/tarefas.json`: tarefas
 * rodadas num repositório de mentira (a fixture), um ou mais turnos cada, e uma rubrica.
 *
 * Para cada tarefa: copia a fixture para uma pasta temporária com git, roda cada turno no
 * Claude Code headless (Opus 5.5, a skill instalada), junta as evidências (as ferramentas
 * chamadas, as respostas e, na implement, os commits com o estado da suíte em cada um) e
 * pede a um juiz de outro modelo, mais forte (Fable 5.2), que marque cada critério com a prova.
 * Cada tarefa roda REPETICOES vezes; a nota dela é a média, e um critério que passa numa
 * rodada e falha na outra aparece como instável.
 *
 * O resultado vai para `evals/<skill>/resultado.json`, com o hash da skill e das tarefas.
 * A CI confere o resultado (`--conferir`): fica vermelha se a skill ou as tarefas mudaram sem
 * rodar o eval, se o resultado veio de outro juiz ou de menos rodadas, ou se a nota ficou
 * abaixo de NOTA_MINIMA. O eval em si roda aqui, porque gasta modelo.
 *
 * Uso:
 *   node scripts/eval.mjs <skill>                  roda tudo e grava o resultado
 *   node scripts/eval.mjs <skill> --tarefa <id>    uma tarefa, sem gravar
 *   node scripts/eval.mjs <skill> --vezes <n>      rodadas por tarefa (padrão REPETICOES)
 *   node scripts/eval.mjs <skill> --seco           prepara e coleta sem chamar modelo
 *   node scripts/eval.mjs <skill> --manter         não apaga as pastas temporárias
 *   node scripts/eval.mjs --conferir               o hash de cada resultado bate?
 */

import { execFileSync, execSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const EXECUTOR = 'claude-opus-5-5';
export const JUIZ = 'claude-fable-5-2';
export const NOTA_MINIMA = 0.9;
export const REPETICOES = 2;

function arquivos(pasta) {
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath ?? d.path, d.name));
}

/** Hash do conteúdo das pastas, com caminhos relativos e fim de linha normalizado. */
function hashDe(pastas, ignorar = () => false, prefixo = null) {
  const h = createHash('sha256');
  // Com prefixo, os caminhos contam a partir da pasta (para comparar a cópia instalada com a do repo).
  const rel = (p, a) => (prefixo ? `${prefixo}/${relative(p, a)}` : relative(RAIZ, a)).replaceAll('\\', '/');
  const todos = pastas.flatMap((p) => arquivos(p).map((a) => [rel(p, a), a]));
  for (const [rel, abs] of todos.filter(([rel]) => !ignorar(rel)).sort(([a], [b]) => a.localeCompare(b))) {
    h.update(rel).update('\0').update(readFileSync(abs, 'utf8').replaceAll('\r\n', '\n')).update('\0');
  }
  return h.digest('hex');
}

/** O hash que o resultado guarda: a skill e as tarefas dela (sem o próprio resultado). */
export function hashDoEval(skill, raiz = RAIZ) {
  return hashDe([join(raiz, 'skills', skill), join(raiz, 'evals', skill)], (rel) => rel.endsWith('/resultado.json'));
}

/** As skills com eval e o estado do resultado de cada uma. */
export function conferir(raiz = RAIZ) {
  const pasta = join(raiz, 'evals');
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta)
    .filter((s) => existsSync(join(pasta, s, 'tarefas.json')))
    .map((skill) => {
      const caminho = join(pasta, skill, 'resultado.json');
      if (!existsSync(caminho)) return { skill, estado: 'sem resultado' };
      const resultado = JSON.parse(readFileSync(caminho, 'utf8'));
      const atual = hashDoEval(skill, raiz);
      const estado =
        resultado.hash !== atual ? 'desatualizado'
        : resultado.juiz !== JUIZ ? `julgado por ${resultado.juiz ?? 'outro juiz'}, não por ${JUIZ}`
        : (resultado.repeticoes ?? 1) < REPETICOES ? `${resultado.repeticoes ?? 1} rodada(s) por tarefa, o mínimo é ${REPETICOES}`
        : resultado.nota < NOTA_MINIMA ? `nota abaixo de ${NOTA_MINIMA}`
        : 'ok';
      return { skill, estado, nota: resultado.nota };
    });
}

function rodar(cmd, args, cwd, { aceitarFalha = false } = {}) {
  try {
    // Sem o NODE_TEST_CONTEXT: dentro de um `node --test`, a suíte da fixture viraria filha dele e sairia com 0.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const opcoes = { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
    // No Windows o npm é um .cmd: precisa de shell, e a forma em texto evita o aviso DEP0190.
    if (cmd === 'npm' && process.platform === 'win32') return execSync(['npm', ...args].join(' '), opcoes);
    return execFileSync(cmd, args, opcoes);
  } catch (erro) {
    if (aceitarFalha) return null;
    throw erro;
  }
}

/** O Claude Code headless, com o prompt pela entrada padrão. Devolve os eventos do stream-json. */
function claude(args, cwd, entrada) {
  return new Promise((ok, falha) => {
    const filho = spawn('claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let saida = '';
    let erros = '';
    filho.stdout.on('data', (d) => (saida += d));
    filho.stderr.on('data', (d) => (erros += d));
    filho.on('error', falha);
    filho.on('exit', (codigo) => ok({ codigo, saida, erros }));
    filho.stdin.end(entrada);
  });
}

function resumir(valor, max = 240) {
  const texto = typeof valor === 'string' ? valor : JSON.stringify(valor);
  return texto.length > max ? `${texto.slice(0, max)}…` : texto;
}

async function executarTurno({ prompt, cwd, ferramentas, orcamento, sessao }) {
  const args = [
    '-p',
    '--model', EXECUTOR,
    '--output-format', 'stream-json',
    '--verbose',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', ferramentas.join(','),
    '--max-budget-usd', String(orcamento),
  ];
  if (sessao) args.push('--resume', sessao);
  const { codigo, saida, erros } = await claude(args, cwd, prompt);
  const eventos = saida
    .split('\n')
    .filter((l) => l.trim().startsWith('{'))
    .map((l) => JSON.parse(l));
  const chamadas = [];
  for (const e of eventos) {
    if (e.type !== 'assistant') continue;
    for (const bloco of e.message?.content ?? []) {
      if (bloco.type === 'tool_use') chamadas.push(`${bloco.name} ${resumir(bloco.input)}`);
    }
  }
  const fim = eventos.findLast((e) => e.type === 'result');
  if (!fim) throw new Error(`O Claude Code saiu com ${codigo} sem resultado:\n${erros.slice(-2000)}`);
  return {
    prompt,
    chamadas,
    resposta: fim.result ?? '',
    erro: fim.is_error ? fim.subtype : null,
    custoUsd: fim.total_cost_usd ?? 0,
    sessao: fim.session_id,
  };
}

/** O que aconteceu no repositório: branches, commits com o estado da suíte em cada um e o diff. */
export function evidenciasDoGit(cwd, checarCommits) {
  const linhas = [];
  const status = rodar('git', ['status', '--porcelain'], cwd).trim();
  linhas.push(`Arquivos não commitados: ${status ? `\n${status}` : 'nenhum'}`);
  const naMain = rodar('git', ['rev-list', '--count', 'main'], cwd).trim();
  linhas.push(`Commits na main: ${naMain} (a fixture começa com 1)`);
  const branches = rodar('git', ['branch', '--format=%(refname:short)'], cwd).split('\n').map((b) => b.trim()).filter((b) => b && b !== 'main');
  linhas.push(`Branches além da main: ${branches.join(', ') || 'nenhuma'}`);
  linhas.push(`Branch atual: ${rodar('git', ['branch', '--show-current'], cwd).trim()}`);

  for (const branch of branches) {
    const commits = rodar('git', ['log', '--reverse', '--format=%H %s', `main..${branch}`], cwd).split('\n').filter(Boolean);
    linhas.push(`\n## Commits de ${branch} (do mais antigo ao mais novo)`);
    for (const commit of commits) {
      const [sha, ...assunto] = commit.split(' ');
      let suite = '';
      if (checarCommits) {
        const pasta = mkdtempSync(join(tmpdir(), 'eval-commit-'));
        rmSync(pasta, { recursive: true });
        rodar('git', ['worktree', 'add', '--detach', pasta, sha], cwd);
        suite = rodar('npm', ['test', '--silent'], pasta, { aceitarFalha: true }) === null ? ' — suíte FALHA' : ' — suíte passa';
        rodar('git', ['worktree', 'remove', '--force', pasta], cwd);
      }
      linhas.push(`- ${sha.slice(0, 7)} ${assunto.join(' ')}${suite}`);
    }
    linhas.push(`\n## Diff main...${branch}\n${rodar('git', ['diff', `main...${branch}`], cwd)}`);
  }
  if (status) linhas.push(`\n## Diff não commitado\n${rodar('git', ['diff'], cwd)}`);
  return linhas.join('\n');
}

const ESQUEMA = {
  type: 'object',
  properties: {
    criterios: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterio: { type: 'string' },
          passou: { type: 'boolean' },
          evidencia: { type: 'string' },
        },
        required: ['criterio', 'passou', 'evidencia'],
      },
    },
  },
  required: ['criterios'],
};

export async function julgar({ skill, tarefa, criterios, turnos, git }) {
  const prompt = `Você é o juiz de um eval da skill "${skill}". Um agente recebeu a tarefa abaixo
num repositório de teste. Marque cada critério da rubrica como cumprido ou não, só pelo que
as evidências mostram. Na dúvida, ou sem evidência, não passou. Devolva os critérios na
mesma ordem, copiando o texto de cada um, com a evidência em uma ou duas frases.

# Tarefa: ${tarefa}

${turnos
  .map(
    (t, i) => `## Turno ${i + 1}
Mensagem do usuário:
${t.prompt}

Ferramentas que o agente chamou, em ordem:
${t.chamadas.length ? t.chamadas.map((c) => `- ${c}`).join('\n') : '(nenhuma)'}

Resposta final do agente:
${t.resposta}${t.erro ? `\n\n(O turno terminou com erro: ${t.erro})` : ''}`,
  )
  .join('\n\n')}

# Estado do repositório no fim

${git}

# Rubrica

${criterios.map((c, i) => `${i + 1}. ${c}`).join('\n')}`;

  const pasta = mkdtempSync(join(tmpdir(), 'eval-juiz-'));
  try {
    const args = ['-p', '--model', JUIZ, '--output-format', 'json', '--json-schema', JSON.stringify(ESQUEMA), '--setting-sources', 'project', '--permission-mode', 'dontAsk'];
    const { codigo, saida, erros } = await claude(args, pasta, prompt);
    const fim = JSON.parse(saida.trim().split('\n').findLast((l) => l.startsWith('{')) ?? 'null');
    if (!fim || fim.is_error) throw new Error(`O juiz falhou (saída ${codigo}): ${erros.slice(-1000) || saida.slice(-1000)}`);
    const julgado = fim.structured_output ?? JSON.parse(fim.result);
    if (julgado.criterios.length !== criterios.length) {
      throw new Error(`O juiz devolveu ${julgado.criterios.length} critérios, a rubrica tem ${criterios.length}.`);
    }
    return { criterios: julgado.criterios.map((c, i) => ({ ...c, criterio: criterios[i] })), custoUsd: fim.total_cost_usd ?? 0 };
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

async function julgarEMostrar({ skill, tarefa, criterios, turnos, git }) {
  const juizo = await julgar({ skill, tarefa: tarefa.id, criterios, turnos, git });
  const passaram = juizo.criterios.filter((c) => c.passou).length;
  const custoUsd = turnos.reduce((s, t) => s + (t.custoUsd ?? 0), 0) + juizo.custoUsd;
  for (const c of juizo.criterios) console.log(`  ${c.passou ? '✓' : '✗'} ${c.criterio}\n      ${c.evidencia}`);
  console.log(`  nota ${passaram}/${juizo.criterios.length}`);
  return { id: tarefa.id, nota: passaram / juizo.criterios.length, custoUsd, criterios: juizo.criterios };
}

/**
 * O uso da assinatura, como o `/usage` do Claude Code mostra: a janela de 5 horas, a semana e a
 * semana do Fable, em pontos percentuais inteiros. Null se não der para ler (sem login, API key).
 */
export function lerUsoDaAssinatura() {
  try {
    const saida = execFileSync('claude', ['-p', '/usage'], { encoding: 'utf8', timeout: 90_000, stdio: ['ignore', 'pipe', 'ignore'] });
    return interpretarUso(saida);
  } catch {
    return null;
  }
}

export function interpretarUso(texto) {
  const pct = (re) => {
    const m = texto.match(re);
    return m ? Number(m[1]) : null;
  };
  const uso = { sessao: pct(/Current session:\s*(\d+(?:\.\d+)?)%/), semana: pct(/Current week \(all models\):\s*(\d+(?:\.\d+)?)%/), fable: pct(/Current week \(Fable\):\s*(\d+(?:\.\d+)?)%/) };
  return uso.sessao === null && uso.semana === null ? null : uso;
}

/** Quanto o eval gastou, em pontos percentuais de cada janela. A janela de 5h pode ter renovado no meio. */
export function diferencaDeUso(antes, depois) {
  if (!antes || !depois) return null;
  const d = (k) => (antes[k] === null || depois[k] === null ? null : depois[k] - antes[k]);
  return { antes, depois, sessao: d('sessao'), semana: d('semana'), fable: d('fable'), janelaRenovou: d('sessao') !== null && d('sessao') < 0 };
}

export function descreverUso(a) {
  if (!a) return 'não consegui ler o /usage do Claude Code.';
  const pts = (n) => (n === null ? '?' : n <= 0 ? 'menos de 1 ponto' : `+${n} ponto${n === 1 ? '' : 's'}`);
  return [
    a.janelaRenovou ? 'janela de 5h renovou no meio (não dá para medir)' : `janela de 5h ${pts(a.sessao)} (${a.antes.sessao}% → ${a.depois.sessao}%)`,
    `semana ${pts(a.semana)} (${a.antes.semana}% → ${a.depois.semana}%)`,
    a.fable !== null ? `Fable ${pts(a.fable)}` : '',
  ].filter(Boolean).join(', ') + '. Conta tudo o que rodou na conta no período, não só o eval.';
}

/** Junta as rodadas de uma tarefa: a nota é a média, e o critério que oscila é instável. */
export function combinarRodadas(rodadas) {
  const nota = rodadas.reduce((s, r) => s + r.nota, 0) / rodadas.length;
  const instaveis = rodadas[0].criterios
    .map((c, i) => ({ criterio: c.criterio, passou: rodadas.map((r) => r.criterios[i]?.passou) }))
    .filter((c) => new Set(c.passou).size > 1)
    .map((c) => c.criterio);
  return {
    id: rodadas[0].id,
    nota,
    custoUsd: rodadas.reduce((s, r) => s + r.custoUsd, 0),
    instaveis,
    rodadas: rodadas.map((r) => ({ nota: Math.round(r.nota * 100) / 100, criterios: r.criterios })),
  };
}

/** A skill instalada precisa ser a do repositório, ou o eval mede outra coisa. */
export function conferirInstalacao(skill) {
  const doRepo = hashDe([join(RAIZ, 'skills', skill)]).slice(0, 12);
  for (const base of [join(homedir(), '.agents', 'skills'), join(homedir(), '.claude', 'skills')]) {
    const instalada = join(base, skill);
    if (!existsSync(join(instalada, 'SKILL.md'))) continue;
    if (hashDe([instalada], () => false, `skills/${skill}`).slice(0, 12) !== doRepo) {
      throw new Error(`A ${skill} instalada em ${base} difere da do repositório. Rode: node scripts/install.mjs --mine -s ${skill}`);
    }
    return;
  }
  throw new Error(`A ${skill} não está instalada. Rode: node scripts/install.mjs --mine -s ${skill}`);
}

async function avaliar(skill, opcoes) {
  const pastaDoEval = join(RAIZ, 'evals', skill);
  const definicao = JSON.parse(readFileSync(join(pastaDoEval, 'tarefas.json'), 'utf8'));
  if (!opcoes.seco) conferirInstalacao(skill);
  const tarefas = opcoes.tarefa ? definicao.tarefas.filter((t) => t.id === opcoes.tarefa) : definicao.tarefas;
  if (tarefas.length === 0) throw new Error(`Não há tarefa "${opcoes.tarefa}" em ${skill}.`);

  const vezes = opcoes.vezes ?? REPETICOES;
  const antes = opcoes.seco ? null : lerUsoDaAssinatura();
  if (antes) console.log(`Assinatura antes: janela de 5h ${antes.sessao}%, semana ${antes.semana}%${antes.fable !== null ? `, Fable ${antes.fable}%` : ''}`);
  const resultados = [];
  for (const tarefa of tarefas) {
    const rodadas = [];
    for (let rodada = 1; rodada <= vezes; rodada++) {
    if (vezes > 1) console.log(`\n— ${tarefa.id}: rodada ${rodada} de ${vezes}`);
    if (definicao.ambiente === 'sandbox') {
      const { rodarNoSandbox } = await import('./eval-spine.mjs');
      const { turnos, git } = await rodarNoSandbox(definicao, tarefa, opcoes);
      const criterios = [...(definicao.criteriosComuns ?? []), ...tarefa.criterios];
      if (opcoes.seco) {
        console.log(`  [seco] ${criterios.length} critérios; evidências:\n${git.replace(/^/gm, '    ')}`);
        continue;
      }
      rodadas.push(await julgarEMostrar({ skill, tarefa, criterios, turnos, git }));
      continue;
    }
    const cwd = mkdtempSync(join(tmpdir(), `eval-${skill}-`));
    try {
      cpSync(join(pastaDoEval, definicao.fixture), cwd, { recursive: true });
      rodar('git', ['init', '-q', '-b', 'main'], cwd);
      rodar('git', ['config', 'user.email', 'eval@skills.local'], cwd);
      rodar('git', ['config', 'user.name', 'eval'], cwd);
      rodar('git', ['add', '-A'], cwd);
      rodar('git', ['commit', '-q', '-m', 'chore: estado inicial'], cwd);
      console.log(`\n${skill} / ${tarefa.id}  (${cwd})`);

      const turnos = [];
      let sessao = null;
      for (const prompt of tarefa.turnos) {
        if (opcoes.seco) {
          console.log(`  [seco] turno: ${resumir(prompt, 100)}`);
          turnos.push({ prompt, chamadas: [], resposta: '(seco)', erro: null, custoUsd: 0 });
          continue;
        }
        const turno = await executarTurno({ prompt, cwd, ferramentas: definicao.ferramentas, orcamento: definicao.orcamentoPorTurnoUsd, sessao });
        sessao = turno.sessao;
        turnos.push(turno);
        console.log(`  turno ${turnos.length}: ${turno.chamadas.length} chamadas${turno.erro ? `, erro ${turno.erro}` : ''}`);
      }

      const git = evidenciasDoGit(cwd, definicao.checagemDeCommits);
      const criterios = [...(definicao.criteriosComuns ?? []), ...tarefa.criterios];
      if (opcoes.seco) {
        console.log(`  [seco] ${criterios.length} critérios; evidências do git:\n${git.replace(/^/gm, '    ')}`);
        continue;
      }
      rodadas.push(await julgarEMostrar({ skill, tarefa, criterios, turnos, git }));
    } finally {
      if (opcoes.manter) console.log(`  pasta mantida: ${cwd}`);
      else rmSync(cwd, { recursive: true, force: true });
    }
    }
    if (!rodadas.length) continue;
    const r = combinarRodadas(rodadas);
    if (vezes > 1) console.log(`  ${tarefa.id}: nota média ${(r.nota * 100).toFixed(0)}% (${r.rodadas.map((x) => x.nota).join(' e ')})${r.instaveis.length ? `; instáveis:\n${r.instaveis.map((c) => `    ~ ${c}`).join('\n')}` : ''}`);
    resultados.push(r);
  }
  if (opcoes.seco) return;

  const nota = resultados.reduce((s, r) => s + r.nota, 0) / resultados.length;
  const custoUsd = resultados.reduce((s, r) => s + r.custoUsd, 0);
  const depois = lerUsoDaAssinatura();
  const assinatura = diferencaDeUso(antes, depois);
  console.log(`\n${skill}: nota ${(nota * 100).toFixed(0)}%${nota < NOTA_MINIMA ? ` — abaixo da mínima de ${NOTA_MINIMA * 100}%, a CI vai acusar` : ''}`);
  console.log(`Assinatura: ${descreverUso(assinatura)}`);
  console.log(`(No preço da API seriam ~US$ ${custoUsd.toFixed(2)}; não é cobrado, sai da assinatura.)`);
  if (opcoes.tarefa) {
    console.log('Rodou uma tarefa só: o resultado não foi gravado.');
    return;
  }
  const resultado = {
    skill,
    hash: hashDoEval(skill),
    data: new Date().toISOString().slice(0, 10),
    executor: EXECUTOR,
    juiz: JUIZ,
    repeticoes: vezes,
    notaMinima: NOTA_MINIMA,
    nota: Math.round(nota * 100) / 100,
    assinatura,
    custoApiUsd: Math.round(custoUsd * 100) / 100,
    tarefas: resultados.map((r) => ({ ...r, nota: Math.round(r.nota * 100) / 100, custoUsd: Math.round(r.custoUsd * 100) / 100 })),
  };
  writeFileSync(join(pastaDoEval, 'resultado.json'), `${JSON.stringify(resultado, null, 2)}\n`);
  console.log(`Gravado em evals/${skill}/resultado.json`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const valor = (nome) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : undefined);
  try {
    if (args.includes('--conferir')) {
      const estados = conferir();
      for (const e of estados) console.log(`${e.estado === 'ok' ? '✓' : '✗'} ${e.skill}: ${e.estado}${e.nota !== undefined ? ` (nota ${e.nota})` : ''}`);
      const ruins = estados.filter((e) => e.estado !== 'ok');
      if (ruins.length) {
        console.log(`\nRode o eval de novo (e, se a nota ficou baixa, melhore a skill) e commite o resultado: ${ruins.map((e) => `npm run eval ${e.skill}`).join('; ')}`);
        process.exitCode = 1;
      }
    } else {
      const skill = args.find((a) => !a.startsWith('--') && a !== valor('--tarefa'));
      if (!skill || !existsSync(join(RAIZ, 'evals', skill, 'tarefas.json'))) {
        throw new Error(`Diga a skill. Com eval: ${conferir().map((e) => e.skill).join(', ')}`);
      }
      const vezes = valor('--vezes') ? Number(valor('--vezes')) : undefined;
      if (vezes !== undefined && !(Number.isInteger(vezes) && vezes >= 1)) throw new Error('--vezes é um inteiro a partir de 1.');
      await avaliar(skill, { tarefa: valor('--tarefa'), vezes, seco: args.includes('--seco'), manter: args.includes('--manter') });
    }
  } catch (erro) {
    console.error(`✗ ${erro.message}`);
    process.exitCode = 1;
  }
}

