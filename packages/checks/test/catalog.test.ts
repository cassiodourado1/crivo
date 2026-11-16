import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { productionChecks } from '@validador/checks';
import { CheckMetaSchema, renderCatalogMarkdown, renderFindingsJsonSchema } from '@validador/core';

const doc = (name: string) => readFile(new URL(`../../../docs/${name}`, import.meta.url), 'utf8');

describe('catálogo de produção (entrega 1 do M1)', () => {
  it('contém o axe-core e a regra de idioma, nesta ordem', () => {
    expect(productionChecks.map((c) => c.meta.id)).toEqual([
      'axe-wcag',
      'axe-best-practice',
      'content-page-language',
    ]);
  });

  it('metadados válidos, IDs únicos e só o estado loaded nesta entrega', () => {
    for (const c of productionChecks) {
      expect(() => CheckMetaSchema.parse(c.meta)).not.toThrow();
      expect(c.states ?? ['loaded']).toEqual(['loaded']);
    }
    const ids = productionChecks.map((c) => c.meta.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('content-page-language: assertion conclusiva, WCAG 3.1.1 (A), contrato 0.2.0', () => {
    expect(productionChecks.find((c) => c.meta.id === 'content-page-language')?.meta).toMatchObject(
      {
        kind: 'assertion',
        normative: 'wcag',
        automationLevel: 'conclusive-capable',
        aggregator: false,
        wcag: [{ criterion: '3.1.1', level: 'A' }],
        nbr: [],
      },
    );
  });

  it('docs/catalogo.md está atualizado (pnpm docs:gerar)', async () => {
    expect(await doc('catalogo.md')).toBe(
      renderCatalogMarkdown(productionChecks.map((c) => c.meta)),
    );
  });

  it('docs/findings.schema.json está atualizado (pnpm docs:gerar)', async () => {
    expect(await doc('findings.schema.json')).toBe(renderFindingsJsonSchema());
  });
});
