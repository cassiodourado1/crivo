import { describe, expect, it } from 'vitest';
import {
  AssertionCheckMetaSchema,
  CheckMetaSchema,
  EvidenceSchema,
  GroupedFindingSchema,
  InformationalCheckMetaSchema,
  PlanUnitSchema,
  UnitResultSchema,
} from '@validador/core';
import { assertionMeta, evidence, informationalMeta, result } from './helpers.js';

const ASSERTION_STATUSES = ['passed', 'failed', 'needs-review', 'not-verified', 'not-applicable'];
const INFORMATIONAL_STATUSES = ['observed', 'not-observed', 'not-verified'];

describe('resultado por unidade (união discriminada por kind)', () => {
  it('informational + failed é inválido', () => {
    expect(UnitResultSchema.safeParse(result('informational', 'failed', 'x')).success).toBe(false);
  });

  it('assertion + observed é inválido', () => {
    expect(UnitResultSchema.safeParse(result('assertion', 'observed', 'x')).success).toBe(false);
  });

  it('informational + observed é válido', () => {
    expect(UnitResultSchema.safeParse(result('informational', 'observed', 'x')).success).toBe(true);
  });

  it('informational + not-observed é válido', () => {
    expect(UnitResultSchema.safeParse(result('informational', 'not-observed', 'x')).success).toBe(
      true,
    );
  });

  it('informational aceita somente seus três status', () => {
    for (const status of [...ASSERTION_STATUSES, ...INFORMATIONAL_STATUSES]) {
      const ok = UnitResultSchema.safeParse(result('informational', status, 'x')).success;
      expect(ok, status).toBe(INFORMATIONAL_STATUSES.includes(status));
    }
  });

  it('assertion aceita somente seus cinco status', () => {
    for (const status of [...ASSERTION_STATUSES, ...INFORMATIONAL_STATUSES]) {
      const ok = UnitResultSchema.safeParse(result('assertion', status, 'x')).success;
      expect(ok, status).toBe(ASSERTION_STATUSES.includes(status));
    }
  });

  it('kind desconhecido é inválido', () => {
    const bad = { ...result('assertion', 'passed', 'x'), kind: 'heuristic' };
    expect(UnitResultSchema.safeParse(bad).success).toBe(false);
  });

  it('failed sem ocorrência e passed com ocorrência são inválidos', () => {
    const failed = { ...result('assertion', 'failed', 'x'), occurrences: [] };
    expect(UnitResultSchema.safeParse(failed).success).toBe(false);
    const passed = {
      ...result('assertion', 'passed', 'x'),
      occurrences: result('assertion', 'failed', 'x').occurrences,
    };
    expect(UnitResultSchema.safeParse(passed).success).toBe(false);
  });

  it('not-verified exige motivo', () => {
    const bad = { ...result('assertion', 'not-verified', 'x'), reason: '' };
    expect(UnitResultSchema.safeParse(bad).success).toBe(false);
  });

  it('campos extras são rejeitados (ex.: score)', () => {
    const bad = { ...result('informational', 'observed', 'x'), score: 10 };
    expect(UnitResultSchema.safeParse(bad).success).toBe(false);
  });
});

describe('metadados de regra', () => {
  it('aceita assertion e informational válidas', () => {
    expect(CheckMetaSchema.safeParse(assertionMeta).success).toBe(true);
    expect(CheckMetaSchema.safeParse(informationalMeta).success).toBe(true);
  });

  it('assertion exige automationLevel válido', () => {
    const { automationLevel: _omit, ...without } = assertionMeta;
    expect(AssertionCheckMetaSchema.safeParse(without).success).toBe(false);
    expect(
      AssertionCheckMetaSchema.safeParse({ ...assertionMeta, automationLevel: 'partial' }).success,
    ).toBe(false);
    expect(
      AssertionCheckMetaSchema.safeParse({
        ...assertionMeta,
        automationLevel: 'human-review-required',
      }).success,
    ).toBe(true);
  });

  it('informational não aceita automationLevel, severidade, nível nem critério WCAG', () => {
    for (const extra of [
      { automationLevel: 'conclusive-capable' },
      { severity: 'serious' },
      { level: 'A' },
      { wcag: ['3.1.1'] },
    ]) {
      expect(
        InformationalCheckMetaSchema.safeParse({ ...informationalMeta, ...extra }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
  });

  it('boa prática não cita WCAG e nível WCAG exige critério', () => {
    expect(
      AssertionCheckMetaSchema.safeParse({ ...assertionMeta, level: 'best-practice' }).success,
    ).toBe(false);
    expect(AssertionCheckMetaSchema.safeParse({ ...assertionMeta, wcag: [] }).success).toBe(false);
    expect(
      AssertionCheckMetaSchema.safeParse({ ...assertionMeta, level: 'best-practice', wcag: [] })
        .success,
    ).toBe(true);
  });

  it('rejeita ID fora do padrão e referência sem https', () => {
    expect(CheckMetaSchema.safeParse({ ...assertionMeta, id: 'Idioma_Pagina' }).success).toBe(
      false,
    );
    expect(
      CheckMetaSchema.safeParse({
        ...assertionMeta,
        references: [{ title: 'x', url: 'http://exemplo.com' }],
      }).success,
    ).toBe(false);
  });
});

describe('evidência, plano e achado agrupado', () => {
  it('campos de evidência não aplicáveis (screenshot, medida) são opcionais', () => {
    expect(EvidenceSchema.safeParse(evidence()).success).toBe(true);
  });

  it('evidência aceita screenshot com destaque e limita HTML a 300 caracteres', () => {
    const full = {
      ...evidence(),
      selector: 'html',
      htmlSnippet: '<html>',
      htmlTruncated: false,
      screenshot: { path: 'capturas/1.png', highlight: { x: 0, y: 0, width: 10, height: 10 } },
      measurement: { name: 'lang', value: null },
      threshold: 'presente',
      suggestion: 'Corrigir.',
    };
    expect(EvidenceSchema.safeParse(full).success).toBe(true);
    expect(EvidenceSchema.safeParse({ ...full, htmlSnippet: 'x'.repeat(301) }).success).toBe(false);
  });

  it('unidade não executada exige motivo; executada não aceita motivo', () => {
    const unit = {
      unitId: 'a::p1::loaded::mobile',
      checkId: 'a',
      pageId: 'p1',
      stateId: 'loaded',
      viewportId: 'mobile',
    };
    expect(PlanUnitSchema.safeParse({ ...unit, executed: false }).success).toBe(false);
    expect(
      PlanUnitSchema.safeParse({ ...unit, executed: false, notExecutedReason: 'HTTP 500' }).success,
    ).toBe(true);
    expect(
      PlanUnitSchema.safeParse({ ...unit, executed: true, notExecutedReason: 'x' }).success,
    ).toBe(false);
  });

  it('achado agrupado reúne ocorrências e não aceita lista vazia', () => {
    const group = {
      groupId: 'g1',
      checkId: 'a',
      kind: 'assertion',
      status: 'failed',
      summary: 'Mesmo problema em celular e desktop.',
      occurrenceIds: ['a::p1::loaded::mobile#1', 'a::p1::loaded::desktop#1'],
      unitIds: ['a::p1::loaded::mobile', 'a::p1::loaded::desktop'],
    };
    expect(GroupedFindingSchema.safeParse(group).success).toBe(true);
    expect(GroupedFindingSchema.safeParse({ ...group, occurrenceIds: [] }).success).toBe(false);
  });
});
