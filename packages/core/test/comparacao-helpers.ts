import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeAnalysis,
  computeCoverage,
  computeSummary,
  makeUnitId,
  type AuditRun,
} from '@validador/core';

/** Execuções reais geradas por scripts/gerar-pares-comparacao.mjs (findings.json 0.4.0). */
export const DADOS = fileURLToPath(new URL('./data/comparacao/', import.meta.url));

export const lerTexto = (nome: string): string => readFileSync(join(DADOS, nome), 'utf8');

export const lerRun = (nome: string): AuditRun => JSON.parse(lerTexto(nome)) as AuditRun;

/** Pares de referência (ordem cronológica: a base é sempre a mais antiga). */
export const EXECUCOES = {
  defeitoA: 'idioma-defeito-a.json',
  corrigidoB: 'idioma-corrigido-b.json',
  defeitoC: 'idioma-defeito-c.json',
  defeitoD: 'idioma-defeito-d.json',
  corrigidoE: 'idioma-corrigido-e.json',
  amostraReduzidaF: 'idioma-defeito-f-amostra-reduzida.json',
} as const;

/** Recalcula summary, coverage e analysis a partir de resultados e plano (como o contrato exige). */
export function recalcular(run: AuditRun): AuditRun {
  const executadas = run.executionPlan.units.filter((u) => u.executed).length;
  run.summary = computeSummary(run.results, executadas, run.groupedFindings.length);
  run.coverage = computeCoverage(run.results, run.checks);
  run.analysis = computeAnalysis(run.results, run.checks);
  return run;
}

/**
 * Copia uma página com suas unidades e resultados sob outro pageId. Usado para criar URL solicitada
 * repetida (identidade ambígua) e para ampliar execuções no benchmark. Agrupamentos são descartados.
 */
export function duplicarPagina(run: AuditRun, pageId: string, novoPageId: string): AuditRun {
  const c = structuredClone(run);
  const pagina = c.sampledPages.find((p) => p.pageId === pageId);
  if (!pagina) throw new Error(`página inexistente no fixture: ${pageId}`);
  c.sampledPages.push({ ...structuredClone(pagina), pageId: novoPageId });
  for (const unidade of c.executionPlan.units.filter((u) => u.pageId === pageId)) {
    const novoUnitId = makeUnitId(unidade.checkId, novoPageId, unidade.stateId, unidade.viewportId);
    c.executionPlan.units.push({ ...unidade, pageId: novoPageId, unitId: novoUnitId });
    const original = c.results.find((r) => r.unitId === unidade.unitId);
    if (!original) throw new Error(`resultado ausente para ${unidade.unitId}`);
    const copia = structuredClone(original);
    copia.unitId = novoUnitId;
    copia.pageId = novoPageId;
    copia.occurrences = copia.occurrences.map((o) => ({
      ...o,
      unitId: novoUnitId,
      occurrenceId: o.occurrenceId.replace(unidade.unitId, novoUnitId),
    }));
    c.results.push(copia);
  }
  c.groupedFindings = [];
  return recalcular(c);
}

/**
 * Remove uma página, suas unidades e resultados (base sintética sem a página). O createdAt é
 * recuado para que a execução derivada seja cronologicamente anterior à original.
 */
export function removerPagina(run: AuditRun, pageId: string, runId: string): AuditRun {
  const c = structuredClone(run);
  c.sampledPages = c.sampledPages.filter((p) => p.pageId !== pageId);
  const removidas = new Set(
    c.executionPlan.units.filter((u) => u.pageId === pageId).map((u) => u.unitId),
  );
  c.executionPlan.units = c.executionPlan.units.filter((u) => !removidas.has(u.unitId));
  c.results = c.results.filter((r) => !removidas.has(r.unitId));
  c.groupedFindings = [];
  c.runId = runId;
  c.createdAt = new Date(Date.parse(run.createdAt) - 60_000).toISOString();
  return recalcular(c);
}

/** Remove uma regra do catálogo, do plano e dos resultados (regra retirada da execução). */
export function removerRegra(run: AuditRun, checkId: string): AuditRun {
  const c = structuredClone(run);
  c.checks = c.checks.filter((x) => x.id !== checkId);
  c.executionPlan.units = c.executionPlan.units.filter((u) => u.checkId !== checkId);
  c.results = c.results.filter((r) => r.checkId !== checkId);
  c.groupedFindings = [];
  return recalcular(c);
}

/**
 * Execução com todas as unidades não executadas (mesma identidade e mesmas datas). Usa os mesmos
 * cálculos do contrato para que os indicadores continuem coerentes com os resultados.
 */
export function zerarExecucao(run: AuditRun): AuditRun {
  const copia = structuredClone(run);
  copia.executionPlan.units = copia.executionPlan.units.map((u) => ({
    ...u,
    executed: false,
    notExecutedReason: 'Execução sem verificação (teste).',
  }));
  copia.results = copia.results.map((r) => ({
    ...r,
    status: 'not-verified',
    completeness: 'not-executed',
    occurrences: [],
    reason: 'Não executada (teste).',
    evidence: [],
  })) as AuditRun['results'];
  copia.groupedFindings = [];
  return recalcular(copia);
}

/** Texto de uma execução com uma substituição literal, para construir entradas inválidas. */
export const trocar = (texto: string, de: string, para: string): string => {
  if (!texto.includes(de)) throw new Error(`trecho não encontrado no fixture: ${de}`);
  return texto.replace(de, para);
};

/** Todas as strings de um valor JSON, em qualquer profundidade (chaves não incluídas). */
export function textosDe(valor: unknown): string[] {
  if (typeof valor === 'string') return [valor];
  if (Array.isArray(valor)) return valor.flatMap(textosDe);
  if (valor !== null && typeof valor === 'object') return Object.values(valor).flatMap(textosDe);
  return [];
}

/** Acrescenta um marcador sintético às mensagens e à reprodução das ocorrências de uma página. */
export function marcarPagina(run: AuditRun, pageId: string, marca: string): AuditRun {
  const c = structuredClone(run);
  for (const r of c.results) {
    if (r.pageId !== pageId) continue;
    r.occurrences = r.occurrences.map((o) => ({
      ...o,
      message: `${o.message} ${marca}`,
      evidence: { ...o.evidence, reproduction: `${o.evidence.reproduction} ${marca}` },
    }));
  }
  return recalcular(c);
}

/**
 * Substitui os resultados de uma página (já existente em `run`) pelos resultados da página p1 de
 * `fonte`, casados por regra, estado e viewport. A identidade de unidade vem de `run`, então o
 * plano continua consistente. Ocorrências recebem o marcador e a URL solicitada da página.
 */
export function comResultadosDe(
  run: AuditRun,
  fonte: AuditRun,
  pageId: string,
  marca: string,
): AuditRun {
  const c = structuredClone(run);
  const pagina = c.sampledPages.find((p) => p.pageId === pageId);
  if (!pagina) throw new Error(`página ${pageId} ausente`);
  const requestedUrl = pagina.requestedUrl;
  const chave = (r: { checkId: string; stateId: string; viewportId: string }) =>
    `${r.checkId}|${r.stateId}|${r.viewportId}`;
  const daFonte = new Map(
    fonte.results.filter((r) => r.pageId === 'p1').map((r) => [chave(r), r] as const),
  );
  c.results = c.results.map((r) => {
    if (r.pageId !== pageId) return r;
    const origem = daFonte.get(chave(r));
    if (!origem) throw new Error(`resultado de origem ausente para ${chave(r)}`);
    const copia = structuredClone(origem);
    copia.unitId = r.unitId;
    copia.pageId = pageId;
    copia.occurrences = copia.occurrences.map((o) => ({
      ...o,
      unitId: r.unitId,
      occurrenceId: o.occurrenceId.replace(origem.unitId, r.unitId),
      message: `${o.message} ${marca}`,
      evidence: {
        ...o.evidence,
        requestedUrl,
        reproduction: `${o.evidence.reproduction} ${marca}`,
      },
    }));
    copia.evidence = copia.evidence.map((e) => ({ ...e, requestedUrl }));
    return copia;
  }) as AuditRun['results'];
  return recalcular(c);
}

/**
 * Página nova (novoPageId) com a URL dada e os resultados de `fonte` (página p1). Equivale a
 * duplicar p1 e trocar os resultados por os de `fonte`.
 */
export function copiaComResultadosDe(
  run: AuditRun,
  fonte: AuditRun,
  novoPageId: string,
  requestedUrl: string,
  marca: string,
): AuditRun {
  const c = duplicarPagina(run, 'p1', novoPageId);
  const pagina = c.sampledPages.find((p) => p.pageId === novoPageId);
  if (!pagina) throw new Error(`página ${novoPageId} ausente após a cópia`);
  pagina.requestedUrl = requestedUrl;
  return comResultadosDe(c, fonte, novoPageId, marca);
}

/**
 * Par com estados opostos em todas as páginas de `urls` (pageId → URL): a base tem os resultados
 * de B e a posterior os de A (regra content-page-language falha em A e passa em B). Assim cada
 * página recebe um item novo na posterior, com marcador próprio por lado (MARCA-BASE-<id> e
 * MARCA-ATUAL-<id>).
 */
export function estadosOpostos(urls: Record<string, string>): { base: AuditRun; atual: AuditRun } {
  const a = lerRun(EXECUCOES.defeitoA);
  const b = lerRun(EXECUCOES.corrigidoB);
  const comUrls = (run: AuditRun) => {
    let c = run;
    for (const id of Object.keys(urls)) {
      if (id !== 'p1' && !c.sampledPages.some((p) => p.pageId === id)) {
        c = duplicarPagina(c, 'p1', id);
      }
    }
    return c;
  };
  let base = comUrls(a);
  let atual = comUrls(b);
  for (const [id, url] of Object.entries(urls)) {
    for (const run of [base, atual]) {
      const pagina = run.sampledPages.find((p) => p.pageId === id);
      if (pagina) pagina.requestedUrl = url;
    }
  }
  base = recalcular(base);
  atual = recalcular(atual);
  for (const id of Object.keys(urls)) {
    base = comResultadosDe(base, b, id, `MARCA-BASE-${id}`);
    atual = comResultadosDe(atual, a, id, `MARCA-ATUAL-${id}`);
  }
  return { base, atual };
}
/**
 * Par com estados opostos por URL completa, sobre o A→B (regra content-page-language: falha em A,
 * passa em B). A página sem query é resolvida; a mesma página com `query` recebe um item novo. Cada
 * lado tem marcadores próprios (`MARCA-<LADO>-<SEM|COM>-QUERY`) nas ocorrências das duas páginas.
 */
export function parOpostoPorQuery(query: string): { base: AuditRun; atual: AuditRun } {
  const a = lerRun(EXECUCOES.defeitoA);
  const b = lerRun(EXECUCOES.corrigidoB);
  const url = a.sampledPages.find((p) => p.pageId === 'p1')?.requestedUrl ?? '';
  const base = copiaComResultadosDe(
    marcarPagina(a, 'p1', 'MARCA-BASE-SEM-QUERY'),
    b,
    'p9',
    `${url}${query}`,
    'MARCA-BASE-COM-QUERY',
  );
  const atual = copiaComResultadosDe(
    marcarPagina(b, 'p1', 'MARCA-ATUAL-SEM-QUERY'),
    a,
    'p9',
    `${url}${query}`,
    'MARCA-ATUAL-COM-QUERY',
  );
  return { base, atual };
}

/**
 * CPF visível em um texto depois de decodificar todas as percent-escapes, em qualquer profundidade
 * (até três rodadas, como a redação). Cobre dígitos e separadores codificados, totais ou parciais.
 */
export function cpfVisivelAposDecodificacao(texto: string): boolean {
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
