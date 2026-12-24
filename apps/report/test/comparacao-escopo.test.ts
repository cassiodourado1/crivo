import { describe, expect, it } from 'vitest';
import {
  compararAuditorias,
  parseComparacao,
  parseFindingsJson,
  type AuditRun,
} from '@validador/core';
import { lerRun, recalcular, EXECUCOES } from '../../../packages/core/test/comparacao-helpers.ts';
import { montarVisaoComparacao, type VisaoComparacao } from '../lib/comparacao/visao.ts';
import { renderizarComparacao } from '../lib/comparacao/html.ts';

const REVISAO = 'revisao-humana-teste';

/**
 * Execução com uma regra de revisão humana sintética (espelhando a regra de idioma nas unidades).
 * Passadas e reprovadas viram "para revisar"; não verificadas continuam não verificadas.
 */
function comRevisaoHumana(nome: string): AuditRun {
  const run = lerRun(nome);
  const base = run.checks.find((c) => c.id === 'content-page-language');
  if (base?.kind !== 'assertion') throw new Error('fixture sem a regra de idioma');
  run.checks.push({
    ...base,
    id: REVISAO,
    title: 'Revisão humana de teste',
    automationLevel: 'human-review-required',
  } as (typeof run.checks)[number]);
  const renomear = (unitId: string) => unitId.replace('content-page-language::', `${REVISAO}::`);
  run.executionPlan.units.push(
    ...run.executionPlan.units
      .filter((u) => u.checkId === 'content-page-language')
      .map((u) => ({ ...u, checkId: REVISAO, unitId: renomear(u.unitId) })),
  );
  run.results.push(
    ...run.results
      .filter((r) => r.checkId === 'content-page-language')
      .map((r) => {
        const status = r.status === 'passed' || r.status === 'failed' ? 'needs-review' : r.status;
        return {
          ...r,
          checkId: REVISAO,
          unitId: renomear(r.unitId),
          status,
          completeness:
            status === 'not-verified' && 'completeness' in r ? r.completeness : 'complete',
          occurrences: [],
          evidence: [],
          reason: 'Revisão humana necessária (teste).',
        } as (typeof run.results)[number];
      }),
  );
  return recalcular(run);
}

function montar(base: AuditRun, atual: AuditRun): VisaoComparacao {
  const resultado = compararAuditorias({
    base: JSON.stringify(base),
    atual: JSON.stringify(atual),
  });
  if (!resultado.ok) {
    throw new Error(`par recusado: ${JSON.stringify(resultado.diagnosticos)}`);
  }
  const comparacao = parseComparacao(JSON.parse(JSON.stringify(resultado.comparacao)));
  return montarVisaoComparacao(
    comparacao,
    {
      base: parseFindingsJson(JSON.stringify(base)),
      atual: parseFindingsJson(JSON.stringify(atual)),
    },
    resultado.identidades,
  );
}

describe('escopo por execução: números do próprio findings.json', () => {
  it('catálogo, cobertura e não verificadas batem com o coverage de cada execução', () => {
    const a = lerRun(EXECUCOES.defeitoA);
    const b = lerRun(EXECUCOES.corrigidoB);
    const visao = montar(a, b);
    const e = visao.escopoExecucoes;

    expect(e.base.catalogo.verificacoes).toBe(a.coverage.catalog.totalChecks);
    expect(e.base.cobertura).toMatchObject({
      numerador: a.coverage.conclusiveAutomatable.numerator,
      denominador: a.coverage.conclusiveAutomatable.denominator,
      razao: a.coverage.conclusiveAutomatable.ratio,
    });
    expect(e.atual.cobertura).toMatchObject({
      numerador: b.coverage.conclusiveAutomatable.numerator,
      denominador: b.coverage.conclusiveAutomatable.denominator,
    });
    // Cada motivo conta uma unidade; a soma fecha com o total de não verificadas.
    const somaMotivos = e.base.naoVerificadasPorMotivo.reduce((s, m) => s + m.unidades, 0);
    expect(somaMotivos).toBe(a.coverage.conclusiveAutomatable.notVerifiedUnits);
  });

  it('o escopo não entra no denominador da comparação (unidades cruzadas)', () => {
    const visao = montar(lerRun(EXECUCOES.defeitoA), lerRun(EXECUCOES.corrigidoB));

    expect(visao.escopo.unidadesCruzadas).toBeGreaterThan(0);
    expect(visao.escopoExecucoes.base.cobertura.denominador).not.toBe(
      visao.escopo.unidadesCruzadas,
    );
  });

  it('sem regra de revisão humana, o painel diz que não há pendências', () => {
    const visao = montar(lerRun(EXECUCOES.defeitoA), lerRun(EXECUCOES.corrigidoB));
    const html = renderizarComparacao(visao, { capturasDisponiveis: new Set() });

    expect(visao.escopoExecucoes.base.pendenciasHumanas.porRegra).toEqual([]);
    expect(html).toContain('Nenhuma pendência de revisão humana registrada');
  });
});

describe('pendências de revisão humana: painel próprio, fora da cobertura', () => {
  it('conta as pendências por regra e não altera a cobertura nem as transições', () => {
    const base = comRevisaoHumana(EXECUCOES.defeitoA);
    const visao = montar(base, lerRun(EXECUCOES.corrigidoB));
    const original = lerRun(EXECUCOES.defeitoA).coverage.conclusiveAutomatable;

    const pendencias = visao.escopoExecucoes.base.pendenciasHumanas;
    expect(pendencias.revisoes).toBeGreaterThan(0);
    expect(pendencias.porRegra).toEqual([
      expect.objectContaining({
        checkId: REVISAO,
        titulo: 'Revisão humana de teste',
        revisoes: pendencias.revisoes,
      }),
    ]);
    // Denominador e numerador da cobertura continuam os da execução sem a regra humana.
    expect(visao.escopoExecucoes.base.cobertura.denominador).toBe(original.denominator);
    expect(visao.escopoExecucoes.base.cobertura.numerador).toBe(original.numerator);
    // Indício de revisão não vira transição nem item decidido.
    const decididos = visao.itens.filter(
      (i) => i.checkId === REVISAO && ['resolved', 'new', 'persistent'].includes(i.status),
    );
    expect(decididos).toEqual([]);
  });

  it('o HTML mostra o painel, as contagens e a separação da cobertura', () => {
    const visao = montar(comRevisaoHumana(EXECUCOES.defeitoA), lerRun(EXECUCOES.corrigidoB));
    const html = renderizarComparacao(visao, { capturasDisponiveis: new Set() });
    const pendencias = visao.escopoExecucoes.base.pendenciasHumanas;

    expect(html).toContain('id="pendencias-humanas"');
    expect(html).toContain(REVISAO);
    expect(html).toContain('Revisão humana de teste');
    expect(html).toContain(`${pendencias.revisoes} para revisar`);
    expect(html).toContain('fora da cobertura e das transições');
    expect(html).toContain('id="escopo"');
  });
});
