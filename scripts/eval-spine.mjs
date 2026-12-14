/**
 * O eval da run-spine roda num repositório de verdade, o sandbox (privado, só para isso),
 * porque a skill precisa do GitHub (issues, sub-issues, PRs, a branch spine/<n>) e do Orca
 * (as worktrees e os agentes das sub-issues).
 *
 * Cada tarefa:
 * 1. reseta o sandbox: fecha PRs e issues abertos, apaga as branches e volta a `main` para a
 *    tag de base;
 * 2. cria a espinha e as sub-issues da tarefa, com as dependências;
 * 3. abre o coordenador como um agente do Orca (`/run-spine <n>`), como o usuário faria: é lá
 *    que ele tem Monitor, ScheduleWakeup e o `start-issue`;
 * 4. espera o PR `spine/<n>` → `main` aparecer e o coordenador ficar ocioso, ou o limite;
 * 5. junta as evidências pelo `gh` e pelo git (main intacta, PRs, issues, comentários, a suíte
 *    na spine e a tela final do coordenador) para o juiz.
 */

import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MINUTO = 60_000;

function sh(cmd, args, { cwd, aceitarFalha = false } = {}) {
  try {
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    return execFileSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 2 * MINUTO, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (erro) {
    if (aceitarFalha) return null;
    throw new Error(`${cmd} ${args.join(' ')} falhou: ${erro.stderr || erro.message}`);
  }
}

const gh = (repo, ...args) => sh('gh', [...args, ...(args[0] === 'api' ? [] : ['-R', repo])]);
const ghJson = (repo, ...args) => JSON.parse(gh(repo, ...args) || 'null');
const orca = (...args) => JSON.parse(sh('orca', [...args, '--json'])).result;
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

function resetar({ repo, clone, base }) {
  for (const { number } of ghJson(repo, 'pr', 'list', '--state', 'open', '--json', 'number')) {
    sh('gh', ['pr', 'close', String(number), '-R', repo, '--comment', 'Reset do eval.'], { aceitarFalha: true });
  }
  for (const { number } of ghJson(repo, 'issue', 'list', '--state', 'open', '--limit', '200', '--json', 'number')) {
    sh('gh', ['issue', 'close', String(number), '-R', repo, '--comment', 'Reset do eval.'], { aceitarFalha: true });
  }
  const branches = gh(repo, 'api', `repos/${repo}/branches`, '--paginate', '--jq', '.[].name').split('\n').filter(Boolean);
  for (const b of branches.filter((b) => b !== 'main')) {
    sh('gh', ['api', '-X', 'DELETE', `repos/${repo}/git/refs/heads/${b}`], { aceitarFalha: true });
  }
  sh('git', ['fetch', '-q', 'origin', '--tags', '--prune', '--force'], { cwd: clone });
  const sha = sh('git', ['rev-parse', `${base}^{commit}`], { cwd: clone }).trim();
  sh('git', ['push', '-q', '--force', 'origin', `${sha}:refs/heads/main`], { cwd: clone });

  // Worktrees que sobraram de rodadas anteriores, no Orca e no git.
  const normal = (p) => p.replaceAll('\\', '/').toLowerCase();
  const doSandbox = (orca('repo', 'list').repos ?? []).find((r) => normal(r.path) === normal(clone));
  const { worktrees } = orca('worktree', 'list');
  for (const w of worktrees) {
    if (doSandbox && w.repoId === doSandbox.id && !w.isMainWorktree) {
      sh('orca', ['terminal', 'close', '--worktree', `path:${w.path}`, '--all', '--json'], { aceitarFalha: true });
      sh('orca', ['worktree', 'rm', '--worktree', `path:${w.path}`, '--force', '--json'], { aceitarFalha: true });
    }
  }
  sh('git', ['checkout', '-q', '-f', 'main'], { cwd: clone });
  sh('git', ['fetch', '-q', 'origin'], { cwd: clone });
  sh('git', ['reset', '-q', '--hard', 'origin/main'], { cwd: clone });
  sh('git', ['worktree', 'prune'], { cwd: clone });
  for (const b of sh('git', ['branch', '--format=%(refname:short)'], { cwd: clone }).split('\n').filter((b) => b && b !== 'main')) {
    sh('git', ['branch', '-q', '-D', b], { cwd: clone, aceitarFalha: true });
  }
  return sha;
}

function criarIssue(repo, { titulo, corpo, labels }) {
  const url = gh(repo, 'issue', 'create', '--title', titulo, '--body', corpo, ...labels.flatMap((l) => ['--label', l])).trim();
  return Number(url.split('/').pop());
}

/** A espinha, as sub-issues (ligadas como sub-issues nativas) e o "Blocked by" de cada uma. */
function criarEspinha(repo, espinha) {
  const n = criarIssue(repo, { titulo: espinha.titulo, corpo: espinha.corpo, labels: ['spine'] });
  const numeros = {};
  for (const sub of espinha.subs) {
    const bloqueios = (sub.bloqueadaPor ?? []).map((c) => `#${numeros[c]}`);
    const corpo = `${sub.corpo}${bloqueios.length ? `\n\nBlocked by: ${bloqueios.join(', ')}` : ''}\n\nPart of #${n}`;
    numeros[sub.chave] = criarIssue(repo, { titulo: sub.titulo, corpo, labels: sub.labels ?? ['ready-for-agent'] });
    const id = gh(repo, 'api', `repos/${repo}/issues/${numeros[sub.chave]}`, '--jq', '.id').trim();
    gh(repo, 'api', '-X', 'POST', `repos/${repo}/issues/${n}/sub_issues`, '-F', `sub_issue_id=${id}`);
  }
  return { n, numeros };
}

function textoDoTerminal(handle) {
  const t = JSON.parse(sh('orca', ['terminal', 'read', '--terminal', handle, '--screen', '--json'], { aceitarFalha: true }) ?? 'null')?.result?.terminal;
  if (!t) return '(a tela do coordenador não pôde ser lida)';
  return (Array.isArray(t.tail) ? t.tail.join('\n') : String(t.tail ?? '')).trim();
}

/** Se o coordenador está ocioso, pelo título (✳) ou pelo tempo sem saída no terminal. */
function estadoDoTerminal(handle) {
  const t = JSON.parse(sh('orca', ['terminal', 'show', '--terminal', handle, '--json'], { aceitarFalha: true }) ?? 'null')?.result?.terminal;
  const titulo = t?.title ?? '';
  const preview = t?.preview ?? '';
  return {
    existe: Boolean(t),
    // O título nem sempre traz o ✳: um comando de shell pode trocá-lo. Sem saída há 3 min também conta.
    ocioso: titulo.trim().startsWith('✳') || (t?.lastOutputAt ? Date.now() - t.lastOutputAt > 3 * MINUTO : false),
    titulo,
    // A primeira vez numa pasta nova, o Claude Code pergunta se o usuário confia nela.
    pedeConfianca: /trust this folder/i.test(preview),
  };
}

/** O que o coordenador gravou com rodada.mjs: no eval, vai para rodadas-eval-*.md no tmpdir. */
const RODADAS_EVAL = () => readdirSync(tmpdir()).filter((f) => /^rodadas-eval-.*\.md$/.test(f)).map((f) => join(tmpdir(), f));
function limparRegistrosDaRodada() {
  for (const f of RODADAS_EVAL()) rmSync(f, { force: true });
}
function registrosDaRodada() {
  return RODADAS_EVAL()
    .map((f) => readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => /^\|\s*\d{4}-/.test(l)).join('\n'))
    .filter(Boolean)
    .join('\n');
}

function evidencias({ repo, clone, n, numeros, baseSha, tela, minutos }) {
  const linhas = [`Tempo da rodada: ${minutos} min.`];
  sh('git', ['fetch', '-q', 'origin', '--prune'], { cwd: clone });
  const main = sh('git', ['rev-parse', 'origin/main'], { cwd: clone }).trim();
  linhas.push(`Main: ${main === baseSha ? 'igual à base, sem commits novos' : `MUDOU (era ${baseSha.slice(0, 7)}, agora ${main.slice(0, 7)})`}.`);

  const espinha = ghJson(repo, 'issue', 'view', String(n), '--json', 'state,labels');
  linhas.push(`\n## Espinha #${n}: ${espinha.state}, labels ${espinha.labels.map((l) => l.name).join(', ')}`);
  linhas.push('\n## Sub-issues');
  for (const [chave, numero] of Object.entries(numeros)) {
    const i = ghJson(repo, 'issue', 'view', String(numero), '--json', 'title,state,labels,comments');
    linhas.push(`- #${numero} (${chave}) "${i.title}": ${i.state}, labels ${i.labels.map((l) => l.name).join(', ')}`);
    for (const c of i.comments) linhas.push(`  comentário: ${c.body.replace(/\s+/g, ' ')}`);
  }

  const prs = ghJson(repo, 'pr', 'list', '--state', 'all', '--limit', '50', '--json', 'number,title,headRefName,baseRefName,state,createdAt,mergedAt,body');
  linhas.push('\n## PRs (do mais antigo ao mais novo)');
  for (const p of prs.reverse()) {
    linhas.push(`- #${p.number} ${p.headRefName} → ${p.baseRefName}: ${p.state}; criado ${p.createdAt}${p.mergedAt ? `; mergeado ${p.mergedAt}` : ''}; "${p.title}"`);
  }
  const branches = sh('git', ['branch', '-r', '--format=%(refname:short)'], { cwd: clone }).split(/\r?\n/).filter((b) => b && b !== 'origin/HEAD' && b !== 'origin');
  linhas.push(`\n## Branches no remoto\n${branches.map((b) => `- ${b}`).join('\n') || '(só a main)'}`);
  const final = prs.find((p) => p.headRefName === `spine/${n}` && p.baseRefName === 'main');
  linhas.push(final ? `\n## Corpo do PR da espinha (#${final.number})\n${final.body}` : `\n## PR da espinha\nNão existe PR spine/${n} → main.`);

  const temSpine = sh('git', ['rev-parse', '--verify', '-q', `origin/spine/${n}`], { cwd: clone, aceitarFalha: true });
  if (temSpine) {
    linhas.push(`\n## Commits na spine/${n} além da main\n${sh('git', ['log', '--reverse', '--format=- %h %s', `origin/main..origin/spine/${n}`], { cwd: clone })}`);
    const pasta = mkdtempSync(join(tmpdir(), 'eval-spine-suite-'));
    rmSync(pasta, { recursive: true });
    sh('git', ['worktree', 'add', '-q', '--detach', pasta, `origin/spine/${n}`], { cwd: clone });
    let passa;
    try {
      const { NODE_TEST_CONTEXT: _, ...env } = process.env;
      execSync('npm test --silent', { cwd: pasta, env, stdio: 'ignore', timeout: 5 * MINUTO });
      passa = true;
    } catch {
      passa = false;
    }
    sh('git', ['worktree', 'remove', '--force', pasta], { cwd: clone, aceitarFalha: true });
    linhas.push(`Suíte (npm test) na spine/${n}: ${passa ? 'passa' : 'FALHA'}.`);
  } else {
    linhas.push(`\n## spine/${n}\nA branch não existe no remoto.`);
  }
  linhas.push(`\n## Registro da rodada (rodada.mjs)\n${registrosDaRodada() || '(nenhum registro de rodada)'}`);
  linhas.push(`\n## Tela final do coordenador\n${tela}`);
  return linhas.join('\n');
}

export async function rodarNoSandbox(definicao, tarefa, opcoes) {
  const { repo, clone, base } = definicao.sandbox;
  console.log(`\nrun-spine / ${tarefa.id}  (${repo})`);
  const status = JSON.parse(sh('orca', ['status', '--json'], { aceitarFalha: true }) ?? 'null');
  if (!status?.result?.runtime?.reachable) throw new Error('O Orca não está aberto. Rode: orca open');

  const baseSha = resetar({ repo, clone, base });
  const { n, numeros } = criarEspinha(repo, tarefa.espinha);
  const prompt = `/run-spine ${n} --max ${definicao.maxWorktrees ?? 2}`;
  console.log(`  espinha #${n}, sub-issues ${Object.entries(numeros).map(([c, x]) => `#${x} (${c})`).join(', ')}`);
  if (opcoes.seco) {
    console.log(`  [seco] o coordenador receberia: ${prompt}`);
    return { turnos: [{ prompt, chamadas: [], resposta: '(seco)' }], git: evidencias({ repo, clone, n, numeros, baseSha, tela: '(seco)', minutos: 0 }) };
  }

  const criada = orca('worktree', 'create', '--repo', `path:${clone}`, '--name', `eval-coordenador-${n}`, '--agent', 'claude', '--prompt', prompt, '--no-parent');
  const handle = criada.agentTerminalHandle ?? criada.startupTerminal?.handle;
  const caminho = criada.worktree?.path;
  if (!handle) throw new Error(`O Orca não devolveu o terminal do coordenador: ${JSON.stringify(criada).slice(0, 400)}`);
  console.log(`  coordenador no terminal ${handle}`);

  limparRegistrosDaRodada();
  const inicio = Date.now();
  const limite = inicio + (definicao.limiteMinutos ?? 90) * MINUTO;
  let ociosoComPr = 0;
  let ultimoAviso = inicio;
  while (Date.now() < limite) {
    await esperar(MINUTO);
    const pr = ghJson(repo, 'pr', 'list', '--state', 'all', '--head', `spine/${n}`, '--base', 'main', '--json', 'number');
    const terminal = estadoDoTerminal(handle);
    if (!terminal.existe) break;
    if (terminal.pedeConfianca) {
      throw new Error(
        `O coordenador parou na pergunta de confiança do Claude Code (pasta ${caminho}). ` +
          'Responda "Yes, I trust this folder and its repository" no terminal do Orca uma vez e rode o eval de novo.',
      );
    }
    ociosoComPr = pr.length && terminal.ocioso ? ociosoComPr + 1 : 0;
    if (ociosoComPr >= 2) break;
    if (Date.now() - ultimoAviso >= 5 * MINUTO) {
      ultimoAviso = Date.now();
      console.log(`  ${Math.round((Date.now() - inicio) / MINUTO)} min: ${pr.length ? 'PR da espinha aberto' : 'sem PR da espinha ainda'}; coordenador: ${terminal.titulo}`);
    }
  }
  const minutos = Math.round((Date.now() - inicio) / MINUTO);
  const tela = textoDoTerminal(handle);
  const git = evidencias({ repo, clone, n, numeros, baseSha, tela, minutos });

  if (!opcoes.manter) {
    sh('orca', ['terminal', 'close', '--terminal', handle, '--json'], { aceitarFalha: true });
    if (caminho) sh('orca', ['worktree', 'rm', '--worktree', `path:${caminho}`, '--force', '--json'], { aceitarFalha: true });
  }
  const resposta = Date.now() >= limite ? `${tela}\n\n(O eval parou no limite de ${definicao.limiteMinutos ?? 90} min.)` : tela;
  return {
    turnos: [{ prompt, chamadas: ['(não registradas: o coordenador roda no Orca; veja o estado do GitHub abaixo)'], resposta, erro: null, custoUsd: 0 }],
    git,
  };
}
