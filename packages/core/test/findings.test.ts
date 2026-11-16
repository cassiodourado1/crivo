import { describe, expect, it } from 'vitest';
import {
  AuditRunSchema,
  makeUnitId,
  parseFindingsJson,
  SCHEMA_VERSION,
  serializeAuditRun,
  type AuditRun,
} from '@validador/core';
import { assertionMeta, buildRun, informationalMeta, result, validRun } from './helpers.js';

const messages = (run: unknown): string[] => {
  const parsed = AuditRunSchema.safeParse(run);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message);
};

describe('contrato do findings.json', () => {
  it('aceita uma execução coerente', () => {
    expect(messages(validRun())).toEqual([]);
  });

  describe('unicidade da unidade (checkId/pageId/stateId/viewportId)', () => {
    it('rejeita duas unidades com a mesma combinação', () => {
      const run = validRun();
      const dup = { ...run.executionPlan.units[0]! };
      run.executionPlan.units.push(dup);
      expect(messages(run).some((m) => m.startsWith('unidade duplicada'))).toBe(true);
    });

    it('rejeita unitId que não corresponde à combinação', () => {
      const run = validRun();
      run.executionPlan.units[0]!.unitId = 'outro-id';
      expect(messages(run).some((m) => m.startsWith('unitId não corresponde'))).toBe(true);
    });

    it('gera IDs distintos para combinações distintas', () => {
      const ids = new Set<string>();
      for (const page of ['p1', 'p2'])
        for (const viewport of ['mobile', 'desktop'])
          for (const check of ['a', 'b']) ids.add(makeUnitId(check, page, 'loaded', viewport));
      expect(ids.size).toBe(8);
    });
  });

  it('exige exatamente um resultado por unidade planejada', () => {
    const missing = validRun();
    missing.results.pop();
    expect(messages(missing).some((m) => m.startsWith('unidade sem resultado'))).toBe(true);

    const extra = validRun();
    extra.results.push(extra.results[0]!);
    expect(messages(extra).some((m) => m.startsWith('mais de um resultado'))).toBe(true);
  });

  it('rejeita resultado com kind diferente do kind da regra', () => {
    const run = buildRun(
      [assertionMeta, informationalMeta],
      [result('informational', 'observed', assertionMeta.id)],
    );
    expect(
      messages(run).some((m) => m.startsWith('resultado informational para regra assertion')),
    ).toBe(true);
  });

  it('unidade planejada e não executada deve ser not-verified', () => {
    const r = result('assertion', 'passed', assertionMeta.id);
    expect(messages(buildRun([assertionMeta], [r], new Set([r.unitId])))).toContain(
      `unidade não executada deve ser not-verified: ${r.unitId}`,
    );
    const nv = result('assertion', 'not-verified', assertionMeta.id);
    expect(messages(buildRun([assertionMeta], [nv], new Set([nv.unitId])))).toEqual([]);
  });

  it('rejeita indicadores que divergem dos resultados', () => {
    const summary = validRun();
    summary.summary.assertion.passed += 1;
    expect(messages(summary)).toContain('summary diverge dos resultados');

    const coverage = validRun();
    coverage.coverage.conclusiveAutomatable.denominator += 1;
    expect(messages(coverage)).toContain('coverage diverge dos resultados');
  });

  it('valida achados agrupados contra ocorrências existentes', () => {
    const run = validRun();
    const failed = run.results.find((r) => r.status === 'failed')!;
    run.groupedFindings.push({
      groupId: 'g1',
      checkId: assertionMeta.id,
      kind: 'assertion',
      status: 'failed',
      summary: 'Agrupado.',
      occurrenceIds: [failed.occurrences[0]!.occurrenceId],
      unitIds: [failed.unitId],
    });
    run.summary.groupedFindings = 1;
    expect(messages(run)).toEqual([]);

    run.groupedFindings[0]!.occurrenceIds = ['inexistente#1'];
    expect(messages(run)).toContain('ocorrência inexistente: inexistente#1');
  });
});

describe('serialização e schemaVersion', () => {
  it('serializa e desserializa sem perda', () => {
    const run = validRun();
    const text = serializeAuditRun(run);
    expect(text.endsWith('\n')).toBe(true);
    const back: AuditRun = parseFindingsJson(text);
    expect(back).toEqual(run);
    expect(serializeAuditRun(back)).toBe(text);
  });

  it('a versão atual do contrato é 0.1.0 e vem no topo do arquivo', () => {
    expect(SCHEMA_VERSION).toBe('0.1.0');
    const text = serializeAuditRun(validRun());
    expect(Object.keys(JSON.parse(text) as object)[0]).toBe('schemaVersion');
    expect((JSON.parse(text) as { schemaVersion: string }).schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('rejeita schemaVersion ausente ou diferente', () => {
    const { schemaVersion: _omit, ...without } = validRun();
    expect(AuditRunSchema.safeParse(without).success).toBe(false);
    expect(AuditRunSchema.safeParse({ ...validRun(), schemaVersion: '0.2.0' }).success).toBe(false);
    expect(AuditRunSchema.safeParse({ ...validRun(), schemaVersion: 1 }).success).toBe(false);
  });

  it('rejeita JSON malformado', () => {
    expect(() => parseFindingsJson('{"schemaVersion":')).toThrow();
  });
});
