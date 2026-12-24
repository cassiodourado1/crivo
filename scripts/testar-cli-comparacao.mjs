import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LIMITES_COMPARACAO_PADRAO, parseComparacao } from '@validador/core';
import {
  DADOS,
  duplicarPagina,
  EXECUCOES,
  estadosOpostos,
  lerRun,
  recalcular,
  removerPagina,
  removerRegra,
  textosDe,
  zerarExecucao,
} from '../packages/core/test/comparacao-helpers.ts';

const CLI = fileURLToPath(new URL('../packages/cli/dist/index.js', import.meta.url));
const A = join(DADOS, EXECUCOES.defeitoA);
const B = join(DADOS, EXECUCOES.corrigidoB);
const C = join(DADOS, EXECUCOES.defeitoC);
const D = join(DADOS, EXECUCOES.defeitoD);
const F = join(DADOS, EXECUCOES.amostraReduzidaF);

async function pasta(t) {
  const dir = await mkdtemp(join(tmpdir(), 'crivo-comparar-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function comando(base, atual, saida) {
  const processado = spawnSync(
    process.execPath,
    [CLI, 'comparar', '--base', base, '--atual', atual, '--saida', saida],
    { encoding: 'utf8', timeout: 20_000 },
  );
  assert.ifError(processado.error);
  assert.equal(processado.signal, null);
  return processado;
}

async function comparar(base, atual, saida) {
  const execucao = comando(base, atual, saida);
  assert.equal(execucao.status, 0, execucao.stderr);
  assert.equal(execucao.stderr, '');
  assert.deepEqual(await readdir(saida), ['comparison.json']);
  const texto = await readFile(join(saida, 'comparison.json'), 'utf8');
  return { ...execucao, texto, dados: parseComparacao(JSON.parse(texto)) };
}

async function gravar(arquivo, dados) {
  await writeFile(arquivo, JSON.stringify(dados), 'utf8');
  return arquivo;
}

const lacuna = (dados, lado, motivo) =>
  assert.ok(dados.lacunas.some((l) => l.lado === lado && l.motivo === motivo));

for (const [nome, base, atual, contagem] of [
  ['A–B', A, B, 'resolvidos'],
  ['B–C', B, C, 'novos'],
  ['C–D', C, D, 'persistentes'],
]) {
  test(`${nome} confirma duas transições documentais e produz bytes estáveis`, async (t) => {
    const dir = await pasta(t);
    const originais = await Promise.all([readFile(base), readFile(atual)]);
    const um = await comparar(base, atual, join(dir, 'um'));
    const dois = await comparar(base, atual, join(dir, 'dois'));
    assert.equal(um.dados.resumo[contagem], 2);
    assert.match(um.stdout, /Transições confirmadas: 2/);
    assert.equal(um.dados.execucoes.base.migracao, undefined);
    assert.equal(um.dados.execucoes.atual.migracao, undefined);
    assert.equal(um.texto, dois.texto);
    assert.deepEqual(await Promise.all([readFile(base), readFile(atual)]), originais);
    // O leitor continua aceitando artefatos históricos com a mesma estrutura nativa.
    assert.equal(parseComparacao({ ...um.dados, schemaVersion: '1.0.0' }).schemaVersion, '1.0.0');
  });
}

test('amostra reduzida registra páginas ausentes e também páginas adicionais no sentido inverso', async (t) => {
  const dir = await pasta(t);
  const { dados } = await comparar(D, F, join(dir, 'reduzida'));
  assert.equal(dados.escopo.paginas.somenteBase.length, 3);
  assert.equal(dados.resumo.resolvidos, 0);
  lacuna(dados, 'atual', 'page-not-sampled');
  const anterior = removerPagina(
    lerRun(EXECUCOES.defeitoD),
    'p3',
    '00000000-0000-4000-8000-0000000000aa',
  );
  const caminho = await gravar(join(dir, 'anterior.json'), anterior);
  const adicional = await comparar(caminho, D, join(dir, 'adicional'));
  assert.equal(adicional.dados.escopo.paginas.somenteAtual.length, 1);
  assert.equal(adicional.dados.resumo.novos, 0);
  lacuna(adicional.dados, 'base', 'page-not-sampled');
});

test('catálogos diferentes preservam duas correções na interseção', async (t) => {
  const dir = await pasta(t);
  const regra = 'content-image-alternative';
  const atual = await gravar(
    join(dir, 'atual.json'),
    removerRegra(lerRun(EXECUCOES.corrigidoB), regra),
  );
  const { dados, stdout } = await comparar(A, atual, join(dir, 'saida'));
  assert.equal(dados.resumo.resolvidos, 2);
  assert.deepEqual(dados.escopo.regras.somenteBase, [regra]);
  lacuna(dados, 'atual', 'rule-missing-in-current');
  assert.match(stdout, /Regras avaliativas presentes em um só lado/);
});

test('viewport parcial mantém somente a correção comprovada no mobile', async (t) => {
  const dir = await pasta(t);
  const base = lerRun(EXECUCOES.defeitoA);
  const resultado = base.results.find(
    (r) => r.unitId === 'content-page-language::p1::loaded::desktop',
  );
  assert.ok(resultado);
  resultado.completeness = 'partial';
  const parcial = await gravar(join(dir, 'parcial.json'), recalcular(base));
  const { dados } = await comparar(parcial, B, join(dir, 'saida'));
  assert.deepEqual(
    dados.itens.filter((i) => i.status === 'resolved').map((i) => i.viewportId),
    ['mobile'],
  );
  lacuna(dados, 'base', 'unit-partial');
});

test('unidade de viewport fora do plano atual aparece como lacuna', async (t) => {
  const dir = await pasta(t);
  const atual = lerRun(EXECUCOES.corrigidoB);
  const unidade = 'content-page-language::p1::loaded::desktop';
  atual.executionPlan.units = atual.executionPlan.units.filter((u) => u.unitId !== unidade);
  atual.results = atual.results.filter((r) => r.unitId !== unidade);
  const caminho = await gravar(join(dir, 'atual.json'), recalcular(atual));
  const { dados } = await comparar(A, caminho, join(dir, 'saida'));
  assert.equal(dados.resumo.resolvidos, 1);
  lacuna(dados, 'atual', 'unit-not-planned');
});

test('par inteiramente inconclusivo retorna 0 e publica artefato com lacunas', async (t) => {
  const dir = await pasta(t);
  const atual = await gravar(join(dir, 'atual.json'), zerarExecucao(lerRun(EXECUCOES.corrigidoB)));
  const { dados, stdout } = await comparar(A, atual, join(dir, 'saida'));
  assert.equal(dados.escopo.unidadesVerificadasNosDoisLados, 0);
  assert.equal(dados.resumo.transicoesConfirmadas, 0);
  assert.match(stdout, /inteiramente inconclusiva/);
  lacuna(dados, 'atual', 'zero-executed-units');
});

function legado(nome, versao) {
  const run = lerRun(nome);
  run.schemaVersion = versao;
  if (versao === '0.2.0') delete run.analysis;
  for (const pagina of run.sampledPages) {
    for (const carga of pagina.loads) delete carga.readiness;
  }
  return run;
}

for (const versao of ['0.2.0', '0.3.0']) {
  test(`legado ${versao} mantém proveniência e falta de prontidão em qualquer lado`, async (t) => {
    const dir = await pasta(t);
    const base = await gravar(join(dir, 'base.json'), legado(EXECUCOES.defeitoA, versao));
    const atual = await gravar(join(dir, 'atual.json'), legado(EXECUCOES.corrigidoB, versao));
    for (const [lado, caminhoBase, caminhoAtual] of [
      ['base', base, B],
      ['atual', A, atual],
    ]) {
      const { dados } = await comparar(caminhoBase, caminhoAtual, join(dir, lado));
      const execucao = dados.execucoes[lado];
      assert.equal(execucao.schemaVersion, '0.4.0');
      assert.equal(
        execucao.runId,
        JSON.parse(await readFile(lado === 'base' ? base : atual)).runId,
      );
      assert.equal(execucao.migracao.esquemaOrigem, versao);
      assert.equal(execucao.migracao.versao, '1.0.0');
      assert.match(execucao.migracao.limitacoes[0], /Prontidão de conteúdo não avaliada/);
      assert.equal(dados.resumo.transicoesConfirmadas, 0);
      assert.equal(dados.escopo.unidadesVerificadasNosDoisLados, 0);
      lacuna(dados, lado, 'readiness-missing');
    }
    const invalido = legado(EXECUCOES.corrigidoB, versao);
    invalido.sampledPages[0].loads[0].readiness = null; // Campo inexistente no esquema de origem.
    await gravar(atual, invalido);
    const saida = join(dir, 'invalido');
    const recusado = comando(A, atual, saida);
    assert.equal(recusado.status, 2, recusado.stderr);
    assert.match(recusado.stderr, /Migração do esquema .* recusada/);
    assert.ok(!(await readdir(dir)).includes('invalido'));
  });
}

test('legado real 0.1.0 migrado nos dois lados e esquema de origem inválido recusado', async (t) => {
  const dir = await pasta(t);
  const original = JSON.parse(
    await readFile(new URL('../packages/core/test/data/findings-0.1.0.json', import.meta.url)),
  );
  const base = await gravar(join(dir, 'base.json'), original);
  const clone = {
    ...original,
    runId: '00000000-0000-4000-8000-0000000000bb',
    createdAt: new Date(Date.parse(original.createdAt) + 60_000).toISOString(),
  };
  const atual = await gravar(join(dir, 'atual.json'), clone);
  const { dados } = await comparar(base, atual, join(dir, 'saida'));
  for (const [lado, run] of [
    ['base', original],
    ['atual', clone],
  ]) {
    const execucao = dados.execucoes[lado];
    assert.equal(execucao.runId, run.runId);
    assert.equal(execucao.createdAt, run.createdAt);
    assert.equal(execucao.schemaVersion, '0.4.0');
    assert.equal(execucao.migracao.esquemaOrigem, '0.1.0');
    assert.equal(execucao.migracao.versao, '1.0.0');
    assert.match(execucao.migracao.limitacoes[0], /Prontidão de conteúdo não avaliada/);
    lacuna(dados, lado, 'readiness-missing');
  }
  assert.equal(dados.resumo.transicoesConfirmadas, 0);
  delete clone.environment;
  await gravar(atual, clone);
  const recusado = comando(base, atual, join(dir, 'invalido'));
  assert.equal(recusado.status, 2, recusado.stderr);
  assert.match(recusado.stderr, /0\.1\.0 válido/);
  assert.ok(!(await readdir(dir)).includes('invalido'));
});

test('JSON inválido, esquema futuro e limites excedidos rejeitam sem artefato', async (t) => {
  const dir = await pasta(t);
  const entrada = join(dir, 'entrada.json');
  const saida = join(dir, 'saida');
  const casos = [
    ['{?', /JSON válido/],
    [Buffer.from([0xff]), /UTF-8 válido/],
    [JSON.stringify({ schemaVersion: '9.0.0' }), /fora do recorte/],
    [
      JSON.stringify({ schemaVersion: '0.4.0', sampledPages: Array(2001).fill(null) }),
      /páginas por arquivo/,
    ],
    [
      JSON.stringify({
        schemaVersion: '0.2.0',
        executionPlan: { units: Array(100001).fill(null) },
      }),
      /unidades por arquivo/,
    ],
  ];
  for (const [texto, mensagem] of casos) {
    await writeFile(entrada, texto);
    const recusado = comando(entrada, B, saida);
    assert.equal(recusado.status, 2, recusado.stderr);
    assert.match(recusado.stderr, mensagem);
  }
  await truncate(entrada, LIMITES_COMPARACAO_PADRAO.maxBytesPorArquivo + 1);
  const grande = comando(A, entrada, saida);
  assert.equal(grande.status, 2, grande.stderr);
  assert.match(grande.stderr, /bytes por arquivo.*atual/);
  assert.deepEqual(await readdir(dir), ['entrada.json']);
});

test('colisão direta, por link simbólico e saída existente preservam os arquivos', async (t) => {
  const dir = await pasta(t);
  const base = join(dir, 'comparison.json');
  const original = await readFile(A);
  await writeFile(base, original);
  const alias = join(dir, 'alias');
  await symlink(dir, alias, 'dir');
  for (const saida of [dir, alias]) {
    const colisao = comando(base, B, saida);
    assert.equal(colisao.status, 2, colisao.stderr);
    assert.match(colisao.stderr, /conflito/);
    assert.deepEqual(await readFile(base), original);
  }
  const outro = join(dir, 'outro');
  await mkdir(outro);
  await symlink(base, join(outro, 'comparison.json'));
  assert.equal(comando(A, B, outro).status, 2);
  assert.deepEqual(await readdir(outro), ['comparison.json']);
  assert.deepEqual(await readdir(dir), ['alias', 'comparison.json', 'outro']);
  assert.deepEqual(await readFile(base), original);
});

test('falha operacional de escrita não deixa comparação nem arquivo temporário', async (t) => {
  const dir = await pasta(t);
  const bloqueio = join(dir, 'arquivo');
  await writeFile(bloqueio, 'original');
  const falha = comando(A, B, join(bloqueio, 'saida'));
  assert.equal(falha.status, 1, falha.stderr);
  assert.match(falha.stderr, /Erro operacional ao gravar/);
  assert.deepEqual(await readdir(dir), ['arquivo']);
  assert.equal(await readFile(bloqueio, 'utf8'), 'original');
});

test('duas publicações simultâneas preservam uma única comparação íntegra', async (t) => {
  const dir = await pasta(t);
  const referencia = await comparar(A, B, join(dir, 'referencia'));
  const saida = join(dir, 'concorrente');
  const publicar = () =>
    new Promise((resolve, reject) => {
      const processo = spawn(
        process.execPath,
        [CLI, 'comparar', '--base', A, '--atual', B, '--saida', saida],
        { stdio: 'ignore', timeout: 20_000 },
      );
      processo.once('error', reject);
      processo.once('close', resolve);
    });
  const codigos = await Promise.all([publicar(), publicar()]);
  assert.deepEqual(codigos.sort(), [0, 2]);
  assert.deepEqual(await readdir(saida), ['comparison.json']);
  assert.equal(await readFile(join(saida, 'comparison.json'), 'utf8'), referencia.texto);
});

/* Redação do comparison.json copiável (M10.4): nada de query, fragmento ou token nas URLs. */
const TOKEN_CLI = 'SEGREDO-cli-9f8e7d6c5b4a3928';

function comTokenNaQuery(run) {
  const c = structuredClone(run);
  for (const pagina of c.sampledPages) {
    pagina.requestedUrl = `${pagina.requestedUrl}?token=${TOKEN_CLI}&ordem=1#sessao-${TOKEN_CLI}`;
    for (const carregamento of pagina.loads) {
      if (carregamento.finalUrl !== null) {
        carregamento.finalUrl = `${carregamento.finalUrl}?token=${TOKEN_CLI}`;
      }
    }
  }
  return recalcular(c);
}

test('comparison.json copiável não grava query, fragmento nem token; a comparação é a mesma', async (t) => {
  const dir = await pasta(t);
  const base = join(dir, 'base.json');
  const atual = join(dir, 'atual.json');
  await gravar(base, comTokenNaQuery(lerRun(EXECUCOES.defeitoA)));
  await gravar(atual, comTokenNaQuery(lerRun(EXECUCOES.corrigidoB)));
  const com = await comparar(base, atual, join(dir, 'com-token'));
  assert.equal(com.texto.includes(TOKEN_CLI), false);
  for (const item of com.dados.itens) {
    const url = new URL(item.pageUrl);
    assert.equal(url.search, '');
    assert.equal(url.hash, '');
  }
  const sem = await comparar(A, B, join(dir, 'sem-token'));
  assert.deepEqual(com.dados.resumo, sem.dados.resumo);
  assert.deepEqual(
    com.dados.itens.map((i) => [i.checkId, i.stateId, i.viewportId, i.status, i.motivos]),
    sem.dados.itens.map((i) => [i.checkId, i.stateId, i.viewportId, i.status, i.motivos]),
  );
});

/* Valores livres do ambiente vêm dos findings.json (insumo não confiável): nada além do campo divergente
 * e de valores de formato estrito chega ao comparison.json nem ao resumo do terminal. */
const MARCADOR_AMBIENTE_CLI = 'MARCADOR-SINTETICO-ambiente-cli-5a9c';

test('marcador sintético em valor livre do ambiente não aparece no comparison.json nem no terminal', async (t) => {
  const dir = await pasta(t);
  const base = lerRun(EXECUCOES.defeitoA);
  const atual = lerRun(EXECUCOES.corrigidoB);
  base.environment.userAgent = `Mozilla/5.0 ${MARCADOR_AMBIENTE_CLI}`;
  atual.environment.userAgent = `Mozilla/5.0 outro ${MARCADOR_AMBIENTE_CLI}`;
  atual.environment.autoplayPolicy = `texto livre ${MARCADOR_AMBIENTE_CLI}`;
  atual.environment.platform = `linux-x64 ${MARCADOR_AMBIENTE_CLI}`;
  const arquivoBase = await gravar(join(dir, 'base.json'), recalcular(base));
  const arquivoAtual = await gravar(join(dir, 'atual.json'), recalcular(atual));
  const com = await comparar(arquivoBase, arquivoAtual, join(dir, 'saida'));
  assert.equal(com.texto.includes(MARCADOR_AMBIENTE_CLI), false);
  assert.equal(com.stdout.includes(MARCADOR_AMBIENTE_CLI), false);
  assert.equal(com.dados.ambiente.comparavel, false);
  assert.deepEqual(com.dados.ambiente.diferencas, [
    { campo: 'plataforma', base: 'linux-x64', atual: '[omitido]' },
    { campo: 'navegador.userAgent', base: '[omitido]', atual: '[omitido]' },
    { campo: 'politicaAutoplay', base: '[omitido]', atual: '[omitido]' },
  ]);
});

/* Telefone no caminho da página (corrido, internacional e percent-encoded): o JSON inteiro da CLI não
 * pode trazer o número em nenhuma forma. */
const NUMERO_TELEFONE_CLI = '11987650432';

test('telefone em forma corrida, internacional ou percent-encoded não sai no comparison.json da CLI', async (t) => {
  for (const forma of [
    '%2B55%2011%2098765-0432',
    '0055%2011%2098765-0432',
    '%2811%29%2098765-0432',
    '+5511987650432',
  ]) {
    const dir = await pasta(t);
    const base = lerRun(EXECUCOES.defeitoA);
    const atual = lerRun(EXECUCOES.corrigidoB);
    for (const run of [base, atual]) {
      const pagina = run.sampledPages.find((p) => p.pageId === 'p1');
      const url = new URL(pagina.requestedUrl);
      url.pathname = `/contato/${forma}`;
      pagina.requestedUrl = url.href;
    }
    const arquivoBase = await gravar(join(dir, 'base.json'), recalcular(base));
    const arquivoAtual = await gravar(join(dir, 'atual.json'), recalcular(atual));
    const com = await comparar(arquivoBase, arquivoAtual, join(dir, 'saida'));
    assert.match(com.texto, /redigido-(telefone|cpf)/, forma);
    for (const valor of textosDe(com.dados)) {
      assert.equal(valor.replace(/\D/g, '').includes(NUMERO_TELEFONE_CLI), false, forma);
    }
    assert.equal(com.texto.includes(forma), false, forma);
  }
});

/* Política 1.4.0: páginas que só diferem pela query recebem alias /~variante-N; colisões que não são só
 * de query (fragmento, caminho com dado sensível ou mistas) continuam com código 2 e sem artefato. */

function semItens(run, pageId = 'p1') {
  const c = structuredClone(run);
  const removidas = new Set(
    c.executionPlan.units.filter((u) => u.pageId === pageId).map((u) => u.unitId),
  );
  c.executionPlan.units = c.executionPlan.units.filter((u) => !removidas.has(u.unitId));
  c.results = c.results.filter((r) => !removidas.has(r.unitId));
  c.groupedFindings = [];
  return c;
}

function comCopiaComQuery(run, query) {
  const c = duplicarPagina(run, 'p1', 'p9');
  const copia = c.sampledPages.find((p) => p.pageId === 'p9');
  if (!copia) throw new Error('fixture sem a cópia');
  copia.requestedUrl = `${copia.requestedUrl}${query}`;
  return recalcular(c);
}

test('página comum sem itens e exclusiva da atual só com outra query: aceitas com alias (código 0)', async (t) => {
  const dir = await pasta(t);
  const origem = lerRun(EXECUCOES.defeitoA);
  const base = recalcular(semItens(origem));
  const atual = semItens(lerRun(EXECUCOES.corrigidoB));
  const p1 = atual.sampledPages.find((p) => p.pageId === 'p1');
  atual.sampledPages.push({
    ...structuredClone(p1),
    pageId: 'p9',
    requestedUrl: `${p1.requestedUrl}?x=1`,
  });
  const arquivoBase = await gravar(join(dir, 'base.json'), base);
  const arquivoAtual = await gravar(join(dir, 'atual.json'), recalcular(atual));
  const saida = join(dir, 'saida');
  const execucao = comando(arquivoBase, arquivoAtual, saida);
  assert.equal(execucao.status, 0, execucao.stderr);
  const dados = parseComparacao(JSON.parse(await readFile(join(saida, 'comparison.json'), 'utf8')));
  assert.equal(dados.escopo.paginas.somenteAtual.length, 1);
  assert.match(dados.escopo.paginas.somenteAtual[0], /\/~variante-2$/);
  assert.equal(dados.escopo.paginas.somenteBase.length, 0);
  assert.equal(execucao.stderr, '');
});

test('páginas distintas que só diferem na query recebem aliases e o artefato não contém a query', async (t) => {
  const dir = await pasta(t);
  const base = comCopiaComQuery(lerRun(EXECUCOES.defeitoA), '?pagina=2');
  const arquivoBase = await gravar(join(dir, 'base.json'), base);
  const saida = join(dir, 'saida');
  const comArtefato = await comparar(arquivoBase, B, saida);
  assert.match(comArtefato.texto, /~variante-1/);
  assert.match(comArtefato.texto, /~variante-2/);
  assert.equal(comArtefato.texto.includes('pagina=2'), false);
  assert.match(comArtefato.stdout, /Itens:/);
});

test('o alias é o mesmo em duas execuções seguidas e com a ordem de páginas invertida no arquivo', async (t) => {
  const dir = await pasta(t);
  const base = comCopiaComQuery(lerRun(EXECUCOES.defeitoA), '?pagina=2');
  const invertida = structuredClone(base);
  invertida.sampledPages.reverse();
  invertida.executionPlan.units.reverse();
  invertida.results.reverse();
  const arquivoBase = await gravar(join(dir, 'base.json'), base);
  const arquivoInvertido = await gravar(join(dir, 'invertido.json'), invertida);
  const um = await comparar(arquivoBase, B, join(dir, 'um'));
  const dois = await comparar(arquivoBase, B, join(dir, 'dois'));
  const tres = await comparar(arquivoInvertido, B, join(dir, 'tres'));
  assert.equal(um.texto, dois.texto);
  assert.equal(um.texto, tres.texto);
});

test('colisão por fragmento é recusada com código 2 e sem artefato', async (t) => {
  const dir = await pasta(t);
  const base = comCopiaComQuery(lerRun(EXECUCOES.defeitoA), '#secao');
  const arquivoBase = await gravar(join(dir, 'base.json'), base);
  const saida = join(dir, 'saida');
  const execucao = comando(arquivoBase, B, saida);
  assert.equal(execucao.status, 2, execucao.stderr);
  assert.match(execucao.stderr, /mesma URL/);
  assert.doesNotMatch(execucao.stderr, /#secao/);
  await assert.rejects(readFile(join(saida, 'comparison.json')), { code: 'ENOENT' });
});

test('colisão mista (query e fragmento) é recusada com código 2 e a mensagem usa só a URL redigida', async (t) => {
  const dir = await pasta(t);
  const base = recalcular(duplicarPagina(lerRun(EXECUCOES.defeitoA), 'p1', 'p9'));
  const copia = base.sampledPages.find((p) => p.pageId === 'p9');
  copia.requestedUrl = `${copia.requestedUrl}?x=1#fim`;
  const p10 = structuredClone(copia);
  p10.pageId = 'p10';
  p10.requestedUrl = copia.requestedUrl.replace('?x=1#fim', '?x=2');
  base.sampledPages.push(p10);
  const arquivoBase = await gravar(join(dir, 'base.json'), base);
  const saida = join(dir, 'saida');
  const execucao = comando(arquivoBase, B, saida);
  assert.equal(execucao.status, 2, execucao.stderr);
  assert.doesNotMatch(execucao.stderr, /\?x=|#fim/);
  await assert.rejects(readFile(join(saida, 'comparison.json')), { code: 'ENOENT' });
});

test('colisão por caminho com dado sensível redigido é recusada com código 2', async (t) => {
  const dir = await pasta(t);
  const base = recalcular(duplicarPagina(lerRun(EXECUCOES.defeitoA), 'p1', 'p9'));
  const pagina = (n) => `http://127.0.0.1:4187/contato/telefone-1191234-567${n}`;
  base.sampledPages.find((p) => p.pageId === 'p1').requestedUrl = pagina(8);
  base.sampledPages.find((p) => p.pageId === 'p9').requestedUrl = pagina(9);
  const arquivoBase = await gravar(join(dir, 'base.json'), base);
  const saida = join(dir, 'saida');
  const execucao = comando(arquivoBase, B, saida);
  assert.equal(execucao.status, 2, execucao.stderr);
  assert.doesNotMatch(execucao.stderr, /1191234/);
  await assert.rejects(readFile(join(saida, 'comparison.json')), { code: 'ENOENT' });
});

test('página comum sem itens e exclusiva da base só com outra query: aceita com alias (código 0)', async (t) => {
  const dir = await pasta(t);
  const base = semItens(lerRun(EXECUCOES.defeitoA));
  const atual = recalcular(semItens(lerRun(EXECUCOES.corrigidoB)));
  const p1 = base.sampledPages.find((p) => p.pageId === 'p1');
  base.sampledPages.push({
    ...structuredClone(p1),
    pageId: 'p9',
    requestedUrl: `${p1.requestedUrl}?x=1`,
  });
  const arquivoBase = await gravar(join(dir, 'base.json'), recalcular(base));
  const arquivoAtual = await gravar(join(dir, 'atual.json'), atual);
  const saida = join(dir, 'saida');
  const execucao = comando(arquivoBase, arquivoAtual, saida);
  assert.equal(execucao.status, 0, execucao.stderr);
  const dados = parseComparacao(JSON.parse(await readFile(join(saida, 'comparison.json'), 'utf8')));
  assert.equal(dados.escopo.paginas.somenteBase.length, 1);
  assert.match(dados.escopo.paginas.somenteBase[0], /\/~variante-2$/);
  assert.equal(dados.escopo.paginas.somenteAtual.length, 0);
  assert.equal(execucao.stderr, '');
});

/*
 * Marcadores sintéticos na query não saem no terminal nem no comparison.json, nem na forma
 * percent-encoded ou HTML-escapada. Mesma regra para o relatório (ver testes do relatório).
 */
const MARCA_CLI = 'MARCA-SEG-CLI';

function formasDoMarcador() {
  return [
    MARCA_CLI,
    encodeURIComponent(MARCA_CLI).toLowerCase(),
    '%3cb%3e',
    '&lt;b&gt;',
    '\\u003cb',
  ];
}

test('marcadores de query no terminal e no comparison.json: nenhuma forma bruta ou escapada aparece', async (t) => {
  const dir = await pasta(t);
  const base = comCopiaComQuery(lerRun(EXECUCOES.defeitoA), `?token=${MARCA_CLI}&senha=<b>x</b>`);
  const arquivoBase = await gravar(join(dir, 'base.json'), base);
  const saida = join(dir, 'saida');
  const execucao = comando(arquivoBase, B, saida);
  assert.equal(execucao.status, 0, execucao.stderr);
  const comparacao = await readFile(join(saida, 'comparison.json'), 'utf8');
  const terminal = `${execucao.stdout}\n${execucao.stderr}`.toLowerCase();
  for (const forma of formasDoMarcador()) {
    assert.equal(comparacao.toLowerCase().includes(forma.toLowerCase()), false, forma);
    assert.equal(terminal.includes(forma.toLowerCase()), false, forma);
  }
  assert.equal(terminal.includes('senha'), false);
});

test('credencial em URL solicitada é recusada com código 2: nada sai no terminal nem no arquivo', async (t) => {
  const dir = await pasta(t);
  const base = comCopiaComQuery(lerRun(EXECUCOES.defeitoA), '?x=1');
  const copia = base.sampledPages.find((p) => p.pageId === 'p9');
  copia.requestedUrl = `http://usuario:${MARCA_CLI}@127.0.0.1:4187/idioma/sem-lang.html?x=1`;
  const arquivoBase = await gravar(join(dir, 'base.json'), recalcular(base));
  const saida = join(dir, 'saida');
  const execucao = comando(arquivoBase, B, saida);
  assert.equal(execucao.status, 2, execucao.stderr);
  const terminal = `${execucao.stdout}\n${execucao.stderr}`;
  assert.equal(terminal.includes(MARCA_CLI), false);
  assert.equal(terminal.includes('usuario'), false);
  await assert.rejects(readFile(join(saida, 'comparison.json')), { code: 'ENOENT' });
});

/* Política 1.5.0 (parecer M11.2, revisão 3): CPF formatado no caminho com extensão não sai no artefato
 * da CLI nem no terminal, com e sem query, e a forma percent-encoded também não. */

const CPF_CLI = /123(?:\.|%2E|%252E)456(?:\.|%2E|%252E)789(?:-|%2D|%252D)00/i;
const CATALOGO_CLI = 'http://127.0.0.1:4187/catalogo-2026-123.456.789-00.foo';
const CATALOGO_CLI_PCT = 'http://127.0.0.1:4187/catalogo-2026-123%2E456%2E789%2D00%2Efoo';

for (const [forma, urls] of [
  ['par original', { p1: CATALOGO_CLI, p9: 'http://127.0.0.1:4187/redigido-segredo.foo' }],
  ['só query', { p1: `${CATALOGO_CLI}?pagina=1`, p9: `${CATALOGO_CLI}?pagina=2` }],
  [
    'só query, percent-encoded',
    { p1: `${CATALOGO_CLI_PCT}?pagina=1`, p9: `${CATALOGO_CLI_PCT}?pagina=2` },
  ],
]) {
  test(`CPF formatado no caminho (${forma}) não sai no comparison.json nem no terminal (código 0 ou 2)`, async (t) => {
    const dir = await pasta(t);
    const { base, atual } = estadosOpostos(urls);
    const arquivoBase = await gravar(join(dir, 'base.json'), base);
    const arquivoAtual = await gravar(join(dir, 'atual.json'), atual);
    const saida = join(dir, 'saida');
    const execucao = comando(arquivoBase, arquivoAtual, saida);
    assert.equal(execucao.status, 0, execucao.stderr);
    const texto = await readFile(join(saida, 'comparison.json'), 'utf8');
    assert.equal(CPF_CLI.test(texto), false, forma);
    assert.equal(CPF_CLI.test(`${execucao.stdout}\n${execucao.stderr}`), false, forma);
    parseComparacao(JSON.parse(texto));
  });
}

/* Parecer M11.2, revisão 4: dígitos do CPF percent-encoded (total ou parcial), com e sem query. Depois
 * de decodificar as percent-escapes em qualquer profundidade, o CPF não pode aparecer no artefato
 * nem no terminal, e os identificadores públicos distintos continuam distintos. */

function cpfVisivelAposDecodificacao(texto) {
  let atual = texto;
  for (let rodada = 0; rodada < 4; rodada += 1) {
    if (/123\.?456\.?789-?00/.test(atual)) return true;
    const proximo = atual.replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m;
      }
    });
    if (proximo === atual) break;
    atual = proximo;
  }
  return /123\.?456\.?789-?00/.test(atual);
}

const DIGITOS_TOTAL_CLI =
  'http://127.0.0.1:4187/catalogo-2026-%31%32%33%2E%34%35%36%2E%37%38%39%2D%30%30%2Efoo';
const DIGITOS_PARCIAL_CLI = 'http://127.0.0.1:4187/catalogo-2026-123.456.7%38%39-00.foo';
// Dupla codificação mista (revisão 5): o `%` do segundo nível como %25 e dígitos ou separadores como %33%31 ou %32E.
const MISTO_CLI = 'http://127.0.0.1:4187/catalogo-2026-%25%33%3123.456.789-00.foo';
const SEPARADOR_MISTO_CLI = 'http://127.0.0.1:4187/catalogo-2026-123%25%32E456%25%32E789-00.foo';
// Prefixo UTF-8 adjacente (revisão 6): é (%C3%A9) ou emoji colado ao CPF, simples, duplo ou misto.
const PREFIXO_SIMPLES_CLI = 'http://127.0.0.1:4187/%C3%A9123.456.789-00.foo';
const PREFIXO_DUPLO_CLI = 'http://127.0.0.1:4187/%25C3%25A9123.456.789-00.foo';
const PREFIXO_EMOJI_CLI = 'http://127.0.0.1:4187/%F0%9F%98%80123.456.789-00.foo';
const PREFIXO_MISTO_CLI = 'http://127.0.0.1:4187/%C3%A9%25%33%3123.456.789-00.foo';
// U+FEFF codificado antes do CPF (revisão 7): o BOM (EF BB BF, simples ou duplo) não pode sumir na decodificação.
const BOM_SIMPLES_CLI = 'http://127.0.0.1:4187/x0%EF%BB%BF%25%33%3123.456.789-00.foo';
const BOM_DUPLO_CLI = 'http://127.0.0.1:4187/x0%25EF%25BB%25BF%25%33%3123.456.789-00.foo';

for (const [forma, urls] of [
  [
    'dígitos totais, par original',
    { p1: DIGITOS_TOTAL_CLI, p9: 'http://127.0.0.1:4187/redigido-segredo.foo' },
  ],
  [
    'dígitos parciais, par original',
    { p1: DIGITOS_PARCIAL_CLI, p9: 'http://127.0.0.1:4187/redigido-segredo.foo' },
  ],
  [
    'dígitos totais, só query',
    { p1: `${DIGITOS_TOTAL_CLI}?pagina=1`, p9: `${DIGITOS_TOTAL_CLI}?pagina=2` },
  ],
  [
    'dígitos parciais, só query',
    { p1: `${DIGITOS_PARCIAL_CLI}?pagina=1`, p9: `${DIGITOS_PARCIAL_CLI}?pagina=2` },
  ],
  [
    'dupla codificação mista, par original',
    { p1: MISTO_CLI, p9: 'http://127.0.0.1:4187/redigido-segredo.foo' },
  ],
  [
    'dupla codificação mista, só query',
    { p1: `${MISTO_CLI}?pagina=1`, p9: `${MISTO_CLI}?pagina=2` },
  ],
  [
    'separador misto, só query',
    { p1: `${SEPARADOR_MISTO_CLI}?pagina=1`, p9: `${SEPARADOR_MISTO_CLI}?pagina=2` },
  ],
  [
    'prefixo UTF-8 simples, par original',
    { p1: PREFIXO_SIMPLES_CLI, p9: 'http://127.0.0.1:4187/redigido-segredo.foo' },
  ],
  [
    'prefixo UTF-8 duplo, só query',
    { p1: `${PREFIXO_DUPLO_CLI}?pagina=1`, p9: `${PREFIXO_DUPLO_CLI}?pagina=2` },
  ],
  [
    'prefixo UTF-8 emoji, só query',
    { p1: `${PREFIXO_EMOJI_CLI}?pagina=1`, p9: `${PREFIXO_EMOJI_CLI}?pagina=2` },
  ],
  [
    'prefixo UTF-8 misto, par original',
    { p1: PREFIXO_MISTO_CLI, p9: 'http://127.0.0.1:4187/redigido-segredo.foo' },
  ],
  [
    'U+FEFF codificado simples, par original',
    { p1: BOM_SIMPLES_CLI, p9: 'http://127.0.0.1:4187/redigido-segredo.foo' },
  ],
  [
    'U+FEFF codificado duplo, só query',
    { p1: `${BOM_DUPLO_CLI}?pagina=1`, p9: `${BOM_DUPLO_CLI}?pagina=2` },
  ],
]) {
  test(`CPF com dígitos codificados (${forma}) não sai no comparison.json nem no terminal, depois de decodificar`, async (t) => {
    const dir = await pasta(t);
    const { base, atual } = estadosOpostos(urls);
    const arquivoBase = await gravar(join(dir, 'base.json'), base);
    const arquivoAtual = await gravar(join(dir, 'atual.json'), atual);
    const saida = join(dir, 'saida');
    const execucao = comando(arquivoBase, arquivoAtual, saida);
    assert.equal(execucao.status, 0, execucao.stderr);
    const texto = await readFile(join(saida, 'comparison.json'), 'utf8');
    assert.equal(cpfVisivelAposDecodificacao(texto), false, forma);
    assert.equal(
      cpfVisivelAposDecodificacao(`${execucao.stdout}\n${execucao.stderr}`),
      false,
      forma,
    );
    assert.equal(CPF_CLI.test(texto), false, forma);
    const dados = parseComparacao(JSON.parse(texto));
    const publicos = dados.itens.map((i) => i.pageUrl);
    for (const url of publicos)
      assert.equal(cpfVisivelAposDecodificacao(decodeURIComponent(url)), false, forma);
  });
}
