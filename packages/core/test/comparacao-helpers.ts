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
