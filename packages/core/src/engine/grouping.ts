import type { GroupedFinding, UnitResult } from '../contracts/result.js';

/**
 * Causas equivalentes entre o axe-core e regras próprias, por demonstração em
 * fixture (mesma condição sobre o mesmo elemento). Sobreposição temática não
 * basta: pares ausentes desta tabela nunca são agrupados.
 */
export const EQUIVALENT_CAUSES: Readonly<Record<string, string>> = {
  'axe:image-alt': 'image-missing-name',
  'axe:role-img-alt': 'image-missing-name',
  'axe:input-image-alt': 'image-missing-name',
  'image-missing-name': 'image-missing-name',
  'axe:label': 'form-missing-name',
  'axe:select-name': 'form-missing-name',
  'form-missing-name': 'form-missing-name',
  'axe:link-name': 'link-empty-name',
  'link-empty-name': 'link-empty-name',
  'axe:html-has-lang': 'lang-missing',
  'lang-missing': 'lang-missing',
};

const SUMMARY: Readonly<Record<string, string>> = {
  'image-missing-name': 'Imagem exposta sem nome acessível (axe e regra própria).',
  'link-empty-name': 'Link sem nome acessível (axe e regra própria).',
  'lang-missing': 'Elemento html sem atributo lang (axe e regra própria).',
  'form-missing-name': 'Campo de formulário sem nome acessível (axe e regra própria).',
};

/**
 * Agrupa somente ocorrências de unidades reprovadas, de regras diferentes, com
 * causa equivalente, no mesmo seletor, página, estado e viewport. Resultados e
 * cobertura não são alterados.
 */
export function groupFindings(results: readonly UnitResult[]): GroupedFinding[] {
  const buckets = new Map<string, GroupedFinding>();
  for (const r of results) {
    if (r.status !== 'failed') continue;
    for (const o of r.occurrences) {
      const canonical = EQUIVALENT_CAUSES[o.cause];
      const selector = o.evidence.selector;
      if (!canonical || !selector) continue;
      const key = JSON.stringify([r.pageId, r.stateId, r.viewportId, selector, canonical]);
      let group = buckets.get(key);
      if (!group) {
        group = {
          groupId: `g:${r.pageId}:${r.stateId}:${r.viewportId}:${canonical}:${buckets.size + 1}`,
          cause: canonical,
          summary: SUMMARY[canonical] ?? canonical,
          pageId: r.pageId,
          stateId: r.stateId,
          viewportId: r.viewportId,
          selector,
          members: [],
        };
        buckets.set(key, group);
      }
      group.members.push({ checkId: r.checkId, unitId: r.unitId, occurrenceId: o.occurrenceId });
    }
  }
  return [...buckets.values()].filter((g) => new Set(g.members.map((m) => m.checkId)).size >= 2);
}
