import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { runAudit, type CheckDefinition, type UnitResult } from '@validador/core';
import { productionChecks } from '@validador/checks';

/**
 * Equivalência do pré-requisito `loadWait`: as regras que o declaram devem produzir, em cada
 * unidade, o mesmo status, completude, motivo e ocorrências do caminho que espera o load.
 * Só o que é volátil (ids de execução, tempos, capturas) fica de fora da comparação.
 */
const COM_PRE_REQUISITO = productionChecks.filter((c) => c.loadWait === 'readiness');
const SEM_PRE_REQUISITO: CheckDefinition[] = COM_PRE_REQUISITO.map(
  ({ loadWait: _pre, ...c }) => c as CheckDefinition,
);

const PAGINAS = [
  'formulario.html',
  'index.html',
  'conteudo.html',
  'idioma/lang-ingles.html',
  'idioma/lang-invalido.html',
];

function estavel(r: UnitResult) {
  return {
    unitId: r.unitId,
    checkId: r.checkId,
    pageId: r.pageId,
    stateId: r.stateId,
    viewportId: r.viewportId,
    kind: r.kind,
    status: r.status,
    completeness: 'completeness' in r ? r.completeness : null,
    reason: r.reason,
    occurrences: r.occurrences,
  };
}

describe('pré-requisito loadWait: equivalência por unidade e ocorrência', () => {
  let server: FixtureServer;
  let comPre: UnitResult[];
  let semPre: UnitResult[];

  beforeAll(async () => {
    server = await startFixtureServer();
    const urls = PAGINAS.map((p) => `${server.url}${p}`);
    const base = { urls, cacheResources: false };
    const a = await runAudit({ ...base, checks: COM_PRE_REQUISITO });
    const b = await runAudit({ ...base, checks: SEM_PRE_REQUISITO });
    comPre = a.results;
    semPre = b.results;
  }, 280_000);

  afterAll(async () => {
    await server.close();
  });

  it('são exatamente as regras de leitura sem dependência de layout, estilo ou terceiros', () => {
    expect(COM_PRE_REQUISITO.map((c) => c.meta.id).sort()).toEqual(
      [
        'content-heading-structure',
        'content-landmarks',
        'content-new-window',
        'content-page-language',
        'content-page-title',
        'form-accessible-name',
        'form-autocomplete',
        'form-errors',
        'form-paste-password',
        'form-required',
      ].sort(),
    );
    for (const c of COM_PRE_REQUISITO) expect(c.readOnly, c.meta.id).toBe(true);
  });

  it('mesmo conjunto de unidades nas duas execuções', () => {
    expect(comPre.map((r) => r.unitId).sort()).toEqual(semPre.map((r) => r.unitId).sort());
    expect(comPre.length).toBeGreaterThan(0);
  });

  it('cada unidade tem o mesmo status, completude, motivo e ocorrências', () => {
    const porId = new Map(semPre.map((r) => [r.unitId, estavel(r)]));
    for (const r of comPre) {
      expect(estavel(r), r.unitId).toEqual(porId.get(r.unitId));
    }
  });

  it('há resultados aprovados e reprovados, não só não verificados (a comparação diz algo)', () => {
    const statuses = new Set(comPre.map((r) => r.status));
    expect(statuses.has('passed') || statuses.has('failed')).toBe(true);
    expect(comPre.filter((r) => r.status === 'not-verified')).toHaveLength(0);
  });
});
