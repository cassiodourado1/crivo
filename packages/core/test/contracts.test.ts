import { describe, expect, it } from 'vitest';
import {
  AssertionCheckMetaSchema,
  CheckMetaSchema,
  EvidenceSchema,
  GroupedFindingSchema,
  InformationalCheckMetaSchema,
  PlanUnitSchema,
  SubResultSchema,
  UnitResultSchema,
  WcagRefSchema,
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

  it('informational + observed e + not-observed são válidos', () => {
    expect(UnitResultSchema.safeParse(result('informational', 'observed', 'x')).success).toBe(true);
    expect(UnitResultSchema.safeParse(result('informational', 'not-observed', 'x')).success).toBe(
      true,
    );
  });

  it('informational aceita somente seus três status e não tem completude', () => {
    for (const status of [...ASSERTION_STATUSES, ...INFORMATIONAL_STATUSES]) {
      const ok = UnitResultSchema.safeParse(result('informational', status, 'x')).success;
      expect(ok, status).toBe(INFORMATIONAL_STATUSES.includes(status));
    }
    const withCompleteness = {
      ...result('informational', 'observed', 'x'),
      completeness: 'complete',
    };
    expect(UnitResultSchema.safeParse(withCompleteness).success).toBe(false);
  });

  it('assertion aceita somente seus cinco status', () => {
    for (const status of [...ASSERTION_STATUSES, ...INFORMATIONAL_STATUSES]) {
      const ok = UnitResultSchema.safeParse(result('assertion', status, 'x')).success;
      expect(ok, status).toBe(ASSERTION_STATUSES.includes(status));
    }
  });

  it('dois eixos: passed e not-applicable exigem complete; not-executed só com not-verified', () => {
    const ok = (status: string, completeness: string) =>
      UnitResultSchema.safeParse(result('assertion', status, 'x', 'mobile', 'p1', { completeness }))
        .success;
    expect(ok('passed', 'complete')).toBe(true);
    expect(ok('passed', 'partial')).toBe(false);
    expect(ok('not-applicable', 'partial')).toBe(false);
    expect(ok('failed', 'partial')).toBe(true);
    expect(ok('failed', 'not-executed')).toBe(false);
    expect(ok('not-verified', 'not-executed')).toBe(true);
    expect(ok('not-verified', 'complete')).toBe(false);
    expect(ok('needs-review', 'complete')).toBe(true);
  });

  it('assertion sem completude é inválido', () => {
    const { completeness: _omit, ...without } = result('assertion', 'passed', 'x') as Record<
      string,
      unknown
    >;
    expect(UnitResultSchema.safeParse(without).success).toBe(false);
  });

  it('failed exige ocorrência; passed não aceita; needs-review aceita com ou sem', () => {
    expect(
      UnitResultSchema.safeParse(
        result('assertion', 'failed', 'x', 'mobile', 'p1', { occurrences: 0 }),
      ).success,
    ).toBe(false);
    expect(
      UnitResultSchema.safeParse(
        result('assertion', 'passed', 'x', 'mobile', 'p1', { occurrences: 1 }),
      ).success,
    ).toBe(false);
    expect(UnitResultSchema.safeParse(result('assertion', 'needs-review', 'x')).success).toBe(true);
    expect(
      UnitResultSchema.safeParse(
        result('assertion', 'needs-review', 'x', 'mobile', 'p1', { occurrences: 2 }),
      ).success,
    ).toBe(true);
  });

  it('ocorrência exige causa', () => {
    const r = result('assertion', 'failed', 'x') as { occurrences: Record<string, unknown>[] };
    delete r.occurrences[0]!.cause;
    expect(UnitResultSchema.safeParse(r).success).toBe(false);
  });

  it('campos extras são rejeitados (ex.: score)', () => {
    const bad = { ...result('informational', 'observed', 'x'), score: 10 };
    expect(UnitResultSchema.safeParse(bad).success).toBe(false);
  });

  it('subResults preserva nós de violations e incomplete da mesma regra', () => {
    const sub = {
      ruleId: 'color-contrast',
      impact: 'serious',
      tags: ['wcag2aa', 'wcag143'],
      wcag: [{ criterion: '1.4.3', level: 'AA' }],
      status: 'failed',
      counts: { violations: 1, incomplete: 1, passes: 3 },
      nodes: [
        {
          category: 'violation',
          target: ['p'],
          htmlSnippet: '<p>',
          htmlTruncated: false,
          summary: null,
          occurrenceId: 'u#1',
        },
        {
          category: 'incomplete',
          target: ['span'],
          htmlSnippet: '<span>',
          htmlTruncated: false,
          summary: null,
          occurrenceId: 'u#2',
        },
      ],
      nodesOmitted: 0,
      error: null,
    };
    expect(SubResultSchema.safeParse(sub).success).toBe(true);
    expect(
      SubResultSchema.safeParse({ ...sub, nodes: [{ ...sub.nodes[0], category: 'pass' }] }).success,
    ).toBe(false);
  });
});

describe('metadados de regra (0.2.0)', () => {
  it('aceita assertion e informational válidas', () => {
    expect(CheckMetaSchema.safeParse(assertionMeta).success).toBe(true);
    expect(CheckMetaSchema.safeParse(informationalMeta).success).toBe(true);
  });

  it('critério com nível conferido contra a tabela oficial da WCAG 2.2', () => {
    expect(WcagRefSchema.safeParse({ criterion: '1.4.4', level: 'AA' }).success).toBe(true);
    expect(WcagRefSchema.safeParse({ criterion: '1.4.4', level: 'A' }).success).toBe(false);
    expect(WcagRefSchema.safeParse({ criterion: '4.1.1', level: 'A' }).success).toBe(false);
    expect(WcagRefSchema.safeParse({ criterion: '9.9.9', level: 'A' }).success).toBe(false);
  });

  it('o level único da regra saiu do contrato', () => {
    expect(AssertionCheckMetaSchema.safeParse({ ...assertionMeta, level: 'A' }).success).toBe(
      false,
    );
  });

  it('assertion exige automationLevel válido', () => {
    const { automationLevel: _omit, ...without } = assertionMeta;
    expect(AssertionCheckMetaSchema.safeParse(without).success).toBe(false);
    expect(
      AssertionCheckMetaSchema.safeParse({ ...assertionMeta, automationLevel: 'partial' }).success,
    ).toBe(false);
  });

  it('informational: normative best-practice, sem automationLevel, severidade nem critério', () => {
    for (const extra of [
      { automationLevel: 'conclusive-capable' },
      { severity: 'serious' },
      { normative: 'wcag' },
      { wcag: [{ criterion: '3.1.1', level: 'A' }] },
    ]) {
      expect(
        InformationalCheckMetaSchema.safeParse({ ...informationalMeta, ...extra }).success,
        JSON.stringify(extra),
      ).toBe(false);
    }
  });

  it('best-practice não cita WCAG e wcag exige critério', () => {
    expect(
      AssertionCheckMetaSchema.safeParse({ ...assertionMeta, normative: 'best-practice' }).success,
    ).toBe(false);
    expect(AssertionCheckMetaSchema.safeParse({ ...assertionMeta, wcag: [] }).success).toBe(false);
    expect(
      AssertionCheckMetaSchema.safeParse({ ...assertionMeta, normative: 'best-practice', wcag: [] })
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
  it('campos de evidência não aplicáveis (screenshot, medida, ruleRef) são opcionais', () => {
    expect(EvidenceSchema.safeParse(evidence()).success).toBe(true);
    expect(
      EvidenceSchema.safeParse({
        ...evidence(),
        ruleRef: { engine: 'axe-core', ruleId: 'image-alt', version: '4.14.1' },
      }).success,
    ).toBe(true);
  });

  it('estado fora da lista do contrato é rejeitado', () => {
    expect(EvidenceSchema.safeParse({ ...evidence(), stateId: 'hover' }).success).toBe(false);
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

  it('achado agrupado exige ao menos dois membros', () => {
    const group = {
      groupId: 'g1',
      cause: 'image-missing-name',
      summary: 'Mesmo problema.',
      pageId: 'p1',
      stateId: 'loaded',
      viewportId: 'mobile',
      selector: 'img',
      members: [
        { checkId: 'a', unitId: 'a::p1::loaded::mobile', occurrenceId: 'a::p1::loaded::mobile#1' },
        { checkId: 'b', unitId: 'b::p1::loaded::mobile', occurrenceId: 'b::p1::loaded::mobile#1' },
      ],
    };
    expect(GroupedFindingSchema.safeParse(group).success).toBe(true);
    expect(
      GroupedFindingSchema.safeParse({ ...group, members: group.members.slice(1) }).success,
    ).toBe(false);
  });
});
