// Mede o comparador de auditorias (M10.1): tempo, pico de RSS incremental e tamanho de entrada e
// saída, com pares de execuções ampliadas a partir dos fixtures reais.
// Uso: pnpm build && node --expose-gc scripts/medir-comparacao.mjs [--mib 2,10,20] [--repeticoes 3] [--saida arq.json]
// A comparação roda num worker; a thread principal amostra o RSS do processo enquanto ele compara.
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, release, platform } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DADOS = join(ROOT, 'packages', 'core', 'test', 'data', 'comparacao');
const ORIGEM = 'http://127.0.0.1:4187';

/**
 * Amplia uma execução real: replica as páginas com URLs distintas (lote N), mantendo plano,
 * resultados e ocorrências coerentes. Agrupamentos são descartados. Roda no worker.
 */
async function ampliar(core, template, copias, runId, createdAt) {
  const { makeUnitId, computeSummary, computeCoverage, computeAnalysis } = core;
  const paginas = [];
  const unidades = [];
  const resultados = [];
  let n = 0;
  for (let lote = 0; lote < copias; lote += 1) {
    const mapa = new Map();
    for (const p of template.sampledPages) {
      n += 1;
      const novoId = `p${n}`;
      mapa.set(p.pageId, novoId);
      const caminho = new URL(p.requestedUrl).pathname;
      const novaUrl = `${ORIGEM}/lote${lote}${caminho}`;
      const loads = p.loads.map((l) => ({
        ...structuredClone(l),
        finalUrl:
          l.finalUrl === null ? null : l.finalUrl.replace(caminho, `/lote${lote}${caminho}`),
      }));
      paginas.push({ ...structuredClone(p), pageId: novoId, requestedUrl: novaUrl, loads });
    }
    for (const u of template.executionPlan.units) {
      const novoId = mapa.get(u.pageId);
      const unitId = makeUnitId(u.checkId, novoId, u.stateId, u.viewportId);
      unidades.push({ ...u, pageId: novoId, unitId });
      const r = template.results.find((x) => x.unitId === u.unitId);
      const copia = structuredClone(r);
      copia.unitId = unitId;
      copia.pageId = novoId;
      copia.occurrences = copia.occurrences.map((o) => ({
        ...o,
        unitId,
        occurrenceId: o.occurrenceId.replace(u.unitId, unitId),
      }));
      resultados.push(copia);
    }
  }
  const executadas = unidades.filter((u) => u.executed).length;
  const run = {
    ...structuredClone(template),
    runId,
    createdAt,
    sampledPages: paginas,
    executionPlan: { ...template.executionPlan, units: unidades },
    results: resultados,
    groupedFindings: [],
  };
  run.summary = computeSummary(run.results, executadas, 0);
  run.coverage = computeCoverage(run.results, run.checks);
  run.analysis = computeAnalysis(run.results, run.checks);
  return run;
}

async function workerMain() {
  const core = await import(join(ROOT, 'packages', 'core', 'dist', 'index.js'));
  const { alvoMiB, modo } = workerData;
  const baseModelo = JSON.parse(readFileSync(join(DADOS, 'idioma-defeito-c.json'), 'utf8'));
  const atualModelo = JSON.parse(readFileSync(join(DADOS, 'idioma-corrigido-e.json'), 'utf8'));
  // Tamanho medido de uma cópia (JSON real), para que o alvo seja o tamanho do arquivo.
  const t0 = Date.parse(baseModelo.createdAt);
  // Custo marginal de uma cópia (diferença entre 2 e 1) e custo fixo (checks, ambiente, metadados).
  const tamanho = async (n) =>
    Buffer.byteLength(
      JSON.stringify(
        await ampliar(
          core,
          baseModelo,
          n,
          '00000000-0000-4000-8000-00000000b000',
          new Date(t0).toISOString(),
        ),
      ),
    );
  const umaCopia = await tamanho(1);
  const porCopia = (await tamanho(2)) - umaCopia;
  const fixo = umaCopia - porCopia;
  const copias = Math.max(1, Math.round((alvoMiB * 1024 * 1024 - fixo) / porCopia));
  const base = await ampliar(
    core,
    baseModelo,
    copias,
    '00000000-0000-4000-8000-00000000b001',
    new Date(t0).toISOString(),
  );
  const atual = await ampliar(
    core,
    atualModelo,
    copias,
    '00000000-0000-4000-8000-00000000a001',
    new Date(t0 + 60_000).toISOString(),
  );
  const textoBase = JSON.stringify(base);
  const textoAtual = JSON.stringify(atual);
  global.gc?.();
  parentPort.postMessage({
    tipo: 'pronto',
    copias,
    bytesBase: Buffer.byteLength(textoBase),
    bytesAtual: Buffer.byteLength(textoAtual),
    modo,
  });
  const inicio = performance.now();
  let r;
  try {
    r = core.compararAuditorias(
      { base: textoBase, atual: textoAtual },
      { limites: workerData.limites },
    );
  } catch (e) {
    if (e instanceof core.ErroOrcamentoComparacao) {
      parentPort.postMessage({
        tipo: 'orcamento',
        limite: e.limite,
        valor: e.valor,
        teto: e.teto,
        mensagem: e.message,
      });
      return;
    }
    throw e;
  }
  const tempoMs = performance.now() - inicio;
  if (!r.ok) {
    parentPort.postMessage({ tipo: 'erro', diagnosticos: r.diagnosticos });
    return;
  }
  const saida = core.serializarComparacao(r.comparacao, r.identidades);
  parentPort.postMessage({
    tipo: 'fim',
    tempoMs,
    bytesSaida: Buffer.byteLength(saida),
    itens: r.comparacao.itens.length,
    transicoes: r.comparacao.resumo.transicoesConfirmadas,
    unidadesVerificadas: r.comparacao.escopo.unidadesVerificadasNosDoisLados,
    paginas: r.comparacao.execucoes.base.paginasAmostradas,
  });
}

/** Uma medição: worker gera as entradas e compara; a principal amostra o RSS no intervalo. */
function medirUma(alvoMiB, limites) {
  return new Promise((ok, falha) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { alvoMiB, modo: 'medicao', limites },
      resourceLimits: { maxOldGenerationSizeMb: 4096 },
    });
    let base = 0;
    let pico = 0;
    let amostra;
    worker.on('message', (m) => {
      if (m.tipo === 'pronto') {
        base = process.memoryUsage().rss;
        pico = base;
        amostra = setInterval(() => {
          pico = Math.max(pico, process.memoryUsage().rss);
        }, 2);
        worker.pronto = m;
      } else if (m.tipo === 'fim') {
        clearInterval(amostra);
        pico = Math.max(pico, process.memoryUsage().rss);
        ok({ ...m, pronto: worker.pronto, picoRssIncrementalMiB: (pico - base) / 1024 / 1024 });
      } else if (m.tipo === 'erro' || m.tipo === 'orcamento') {
        clearInterval(amostra);
        ok({ ...m, pronto: worker.pronto });
      }
    });
    worker.on('error', (e) => {
      clearInterval(amostra);
      falha(e);
    });
  });
}

const percentil = (valores, p) => {
  const ordenados = [...valores].sort((a, b) => a - b);
  const i = Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1);
  return ordenados[Math.max(0, i)];
};

const LIMITES_AMPLIADOS = {
  maxPaginasPorArquivo: 20_000,
  maxUnidadesPorArquivo: 400_000,
  maxChavesComparadas: 400_000,
};

async function main() {
  const { values } = parseArgs({
    options: {
      mib: { type: 'string', default: '2,10,20' },
      repeticoes: { type: 'string', default: '3' },
      saida: { type: 'string' },
    },
  });
  const tamanhos = values.mib.split(',').map(Number);
  const repeticoes = Number(values.repeticoes);
  const resultados = [];
  for (const mib of tamanhos) {
    for (const [modo, limites] of [
      ['orcamento-padrao', undefined],
      ['orcamento-ampliado', LIMITES_AMPLIADOS],
    ]) {
      const rodadas = [];
      for (let i = 0; i < repeticoes; i += 1) {
        const m = await medirUma(mib, limites);
        if (m.tipo === 'orcamento') {
          console.error(
            `alvo ${mib} MiB (${modo}): orçamento excedido (${m.limite}: ${m.valor} > ${m.teto})`,
          );
          resultados.push({
            alvoMiB: mib,
            limites: modo,
            orcamentoExcedido: {
              limite: m.limite,
              valor: m.valor,
              teto: m.teto,
              mensagem: m.mensagem,
            },
          });
          break;
        }
        if (m.tipo === 'erro')
          throw new Error(`comparação recusada: ${JSON.stringify(m.diagnosticos)}`);
        rodadas.push(m);
        console.error(
          `alvo ${mib} MiB (${modo}), rodada ${i + 1}: ${m.tempoMs.toFixed(0)} ms, pico ${m.picoRssIncrementalMiB.toFixed(1)} MiB`,
        );
      }
      if (rodadas.length === 0) continue;
      const tempos = rodadas.map((r) => r.tempoMs);
      resultados.push({
        alvoMiB: mib,
        limites: modo,
        copias: rodadas[0].pronto.copias,
        entradaMiB: +(
          (rodadas[0].pronto.bytesBase + rodadas[0].pronto.bytesAtual) /
          1024 /
          1024
        ).toFixed(2),
        saidaKiB: +(rodadas[0].bytesSaida / 1024).toFixed(1),
        paginasPorArquivo: rodadas[0].paginas,
        itens: rodadas[0].itens,
        transicoesConfirmadas: rodadas[0].transicoes,
        unidadesVerificadasNosDoisLados: rodadas[0].unidadesVerificadas,
        repeticoes: rodadas.length,
        medianaMs: +percentil(tempos, 50).toFixed(1),
        p95Ms: +percentil(tempos, 95).toFixed(1),
        picoRssIncrementalMiB: +Math.max(...rodadas.map((r) => r.picoRssIncrementalMiB)).toFixed(1),
      });
    }
  }
  const relatorio = {
    geradoEm: new Date().toISOString(),
    node: process.version,
    plataforma: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model ?? 'desconhecida',
    nucleos: cpus().length,
    memoriaTotalGiB: +(totalmem() / 1024 ** 3).toFixed(1),
    metaProvisoria: {
      p95Ms: 2000,
      picoRssIncrementalMiB: 128,
      referencia: 'dois arquivos de 2 MiB',
    },
    limitesAmpliados: LIMITES_AMPLIADOS,
    medicoes: resultados,
  };
  const texto = `${JSON.stringify(relatorio, null, 2)}\n`;
  if (values.saida) writeFileSync(values.saida, texto);
  process.stdout.write(texto);
}

if (isMainThread) {
  await main();
} else {
  await workerMain();
}
