import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { productionChecks } from '@validador/checks';
import { CheckMetaSchema, renderCatalogMarkdown, renderFindingsJsonSchema } from '@validador/core';

const doc = (name: string) => readFile(new URL(`../../../docs/${name}`, import.meta.url), 'utf8');

describe('catálogo de produção', () => {
  it('contém somente a regra aprovada no M0', () => {
    expect(productionChecks.map((c) => c.meta.id)).toEqual(['content-page-language']);
  });

  it('metadados de todas as regras são válidos e IDs são únicos', () => {
    for (const c of productionChecks) expect(() => CheckMetaSchema.parse(c.meta)).not.toThrow();
    const ids = productionChecks.map((c) => c.meta.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('content-page-language é assertion conclusive-capable para WCAG 3.1.1 (A)', () => {
    const meta = productionChecks[0]!.meta;
    expect(meta).toMatchObject({
      kind: 'assertion',
      automationLevel: 'conclusive-capable',
      wcag: ['3.1.1'],
      level: 'A',
      nbr: [],
    });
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
