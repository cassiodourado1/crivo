import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { AuditRunSchema, migrateFindings010To020, WCAG22_SOURCE } from '@validador/core';

const legacy = async (): Promise<Record<string, unknown>> =>
  JSON.parse(
    await readFile(new URL('./data/findings-0.1.0.json', import.meta.url), 'utf8'),
  ) as Record<string, unknown>;

describe('migração 0.1.0 → atual (0.4.0)', () => {
  it('migra o findings-fixture.json real do M0 e gera arquivo válido', async () => {
    const input = await legacy();
    const original = structuredClone(input);
    const { run, report } = migrateFindings010To020(input);
    expect(report.notConverted).toEqual([]);
    expect(report.divergences).toEqual([]);
    expect(run).not.toBeNull();
    expect(AuditRunSchema.safeParse(run).success).toBe(true);
    expect(input).toEqual(original); // original preservado

    const check = run!.checks[0]!;
    expect(check).toMatchObject({
      id: 'content-page-language',
      normative: 'wcag',
      wcag: [{ criterion: '3.1.1', level: 'A' }],
      aggregator: false,
    });
    expect('level' in check).toBe(false);
    expect(run!.schemaVersion).toBe('0.4.0');
    for (const p of run!.sampledPages) for (const l of p.loads) expect(l.readiness).toBeNull();
    expect(run!.limitations).toContainEqual(
      expect.stringMatching(/Prontidão de conteúdo não avaliada/),
    );
    expect(run!.runId).toBe(original.runId);
    expect(run!.results.map((r) => r.status)).toEqual(
      (original.results as { status: string }[]).map((r) => r.status),
    );
    for (const r of run!.results) {
      if (r.kind !== 'assertion') continue;
      expect(r.completeness).toBe(
        r.status === 'needs-review' || r.status === 'not-verified' ? 'partial' : 'complete',
      );
    }
    expect(report.wcagTable.sha256).toBe(WCAG22_SOURCE.sha256);
    expect(run!.limitations.at(-1)).toMatch(/migrado de 0\.1\.0 para 0\.4\.0/);
  });

  it('critério inexistente na WCAG 2.2 (4.1.1) bloqueia e é relatado', async () => {
    const input = await legacy();
    (input.checks as { wcag: string[] }[])[0]!.wcag = ['4.1.1'];
    const { run, report } = migrateFindings010To020(input);
    expect(run).toBeNull();
    expect(report.notConverted).toEqual([
      'regra content-page-language: critério 4.1.1 removido na WCAG 2.2',
    ]);
  });

  it('nível antigo divergente da tabela bloqueia, sem escolher um lado', async () => {
    const input = await legacy();
    (input.checks as { level: string }[])[0]!.level = 'AA';
    const { run, report } = migrateFindings010To020(input);
    expect(run).toBeNull();
    expect(report.divergences[0]).toMatch(
      /level antigo AA diverge da tabela WCAG 2.2 \(3\.1\.1=A\)/,
    );
  });

  it('completude não comprovável (regra desconhecida) bloqueia a conversão', async () => {
    const input = await legacy();
    const checks = input.checks as { id: string }[];
    const results = input.results as { checkId: string; unitId: string }[];
    const units = (input.executionPlan as { units: { checkId: string; unitId: string }[] }).units;
    const rename = (id: string) => id.replace('content-page-language', 'regra-desconhecida');
    checks[0]!.id = 'regra-desconhecida';
    for (const r of results) {
      r.checkId = 'regra-desconhecida';
      r.unitId = rename(r.unitId);
      for (const o of (r as unknown as { occurrences: { unitId: string; occurrenceId: string }[] })
        .occurrences) {
        o.unitId = rename(o.unitId);
        o.occurrenceId = rename(o.occurrenceId);
      }
    }
    for (const u of units) {
      u.checkId = 'regra-desconhecida';
      u.unitId = rename(u.unitId);
    }
    const { run, report } = migrateFindings010To020(input);
    expect(run).toBeNull();
    expect(report.notConverted[0]).toMatch(
      /completude de (passed|failed) não comprovável para regra-desconhecida/,
    );
  });

  it('arquivo que não é 0.1.0 válido não é convertido', () => {
    const { run, report } = migrateFindings010To020({ schemaVersion: '0.2.0' });
    expect(run).toBeNull();
    expect(report.notConverted[0]).toMatch(/não é um findings\.json 0\.1\.0 válido/);
  });
});
