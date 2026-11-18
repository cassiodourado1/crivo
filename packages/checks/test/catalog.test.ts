import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { productionChecks } from '@validador/checks';
import {
  CheckMetaSchema,
  renderCatalogMarkdown,
  renderFindingsJsonSchema,
  renderWcagMappingMarkdown,
} from '@validador/core';

const doc = (name: string) => readFile(new URL(`../../../docs/${name}`, import.meta.url), 'utf8');

describe('catálogo de produção do M1 (catálogo v3)', () => {
  it('contém as 13 regras do M1, as 23 do M2 e as 6 do M3; content-image-of-text adiada', () => {
    expect(productionChecks.map((c) => c.meta.id)).toEqual([
      'axe-wcag',
      'axe-best-practice',
      'content-page-title',
      'content-page-language',
      'content-link-accessible-name',
      'content-link-purpose',
      'content-heading-structure',
      'content-landmarks',
      'content-image-alternative',
      'content-zoom',
      'media-captions',
      'media-autoplay-audio',
      'content-new-window',
      'keyboard-traversal',
      'keyboard-focus-visible',
      'keyboard-focus-not-obscured',
      'keyboard-skip-link',
      'keyboard-focus-order',
      'keyboard-menu',
      'keyboard-modal',
      'form-accessible-name',
      'form-autocomplete',
      'form-errors',
      'form-required',
      'form-paste-password',
      'form-captcha',
      'layout-reflow',
      'layout-text-resize',
      'layout-text-spacing',
      'layout-orientation',
      'layout-nontext-contrast',
      'layout-forced-colors',
      'layout-reduced-motion',
      'pointer-target-size',
      'pointer-drag-alternative',
      'pointer-hover-focus',
      'dynamic-status-messages',
      'dynamic-moving-content',
      'dynamic-time-limits',
      'dynamic-color-only',
      'brasil-overlay-detection',
      'brasil-libras-presence',
    ]);
  });

  it('metadados válidos, IDs únicos; axe em todos os estados e regras próprias só em loaded', () => {
    for (const c of productionChecks) {
      expect(() => CheckMetaSchema.parse(c.meta)).not.toThrow();
      const expected =
        c.meta.family === 'axe'
          ? ['loaded', 'menu-open', 'modal-open', 'form-empty-validated']
          : c.meta.id === 'form-errors'
            ? ['form-empty-validated']
            : ['loaded'];
      expect(c.states ?? ['loaded'], c.meta.id).toEqual(expected);
    }
    const ids = productionChecks.map((c) => c.meta.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('classificação do catálogo v3: conclusivas, de revisão humana e informativa', () => {
    const by = (id: string) => productionChecks.find((c) => c.meta.id === id)?.meta;
    for (const id of [
      'axe-wcag',
      'content-page-title',
      'content-page-language',
      'content-link-accessible-name',
      'content-image-alternative',
    ]) {
      expect(by(id), id).toMatchObject({
        kind: 'assertion',
        automationLevel: 'conclusive-capable',
        normative: 'wcag',
      });
    }
    for (const id of [
      'content-link-purpose',
      'content-heading-structure',
      'content-landmarks',
      'content-zoom',
      'media-captions',
      'media-autoplay-audio',
    ]) {
      expect(by(id), id).toMatchObject({
        kind: 'assertion',
        automationLevel: 'human-review-required',
      });
    }
    expect(by('axe-best-practice')).toMatchObject({ normative: 'best-practice', wcag: [] });
    expect(by('content-new-window')).toMatchObject({
      kind: 'informational',
      normative: 'best-practice',
      wcag: [],
    });
    for (const id of [
      'dynamic-status-messages',
      'dynamic-moving-content',
      'dynamic-time-limits',
      'dynamic-color-only',
    ]) {
      expect(by(id), id).toMatchObject({
        kind: 'assertion',
        family: 'dynamic',
        normative: 'wcag',
        automationLevel: 'human-review-required',
      });
    }
    for (const id of ['brasil-overlay-detection', 'brasil-libras-presence']) {
      expect(by(id), id).toMatchObject({
        kind: 'informational',
        family: 'brasil',
        normative: 'best-practice',
        wcag: [],
      });
    }
    expect(by('dynamic-time-limits')?.wcag).toEqual([{ criterion: '2.2.1', level: 'A' }]);
    expect(by('content-zoom')?.wcag).toEqual([{ criterion: '1.4.4', level: 'AA' }]);
    expect(by('content-heading-structure')?.wcag).toEqual([
      { criterion: '1.3.1', level: 'A' },
      { criterion: '2.4.6', level: 'AA' },
    ]);
  });

  it('content-page-language: assertion conclusiva, WCAG 3.1.1 (A), contrato 0.2.0', () => {
    expect(productionChecks.find((c) => c.meta.id === 'content-page-language')?.meta).toMatchObject(
      {
        kind: 'assertion',
        normative: 'wcag',
        automationLevel: 'conclusive-capable',
        aggregator: false,
        wcag: [{ criterion: '3.1.1', level: 'A' }],
        nbr: ['5.13.2'],
      },
    );
  });

  it('docs/catalogo.md está atualizado (pnpm docs:gerar)', async () => {
    expect(await doc('catalogo.md')).toBe(
      renderCatalogMarkdown(productionChecks.map((c) => c.meta)),
    );
  });

  it('docs/mapeamento-wcag.md está atualizado (pnpm docs:gerar)', async () => {
    expect(await doc('mapeamento-wcag.md')).toBe(
      renderWcagMappingMarkdown(productionChecks.map((c) => c.meta)),
    );
  });

  it('docs/findings.schema.json está atualizado (pnpm docs:gerar)', async () => {
    expect(await doc('findings.schema.json')).toBe(renderFindingsJsonSchema());
  });
});
