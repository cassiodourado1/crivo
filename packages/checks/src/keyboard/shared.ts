import type { AssertionCheckMeta } from '@validador/core';

/** Referências e campos comuns às regras de teclado (catálogo M2 v2, entrega 1). */
export const KEYBOARD_BASE: Pick<
  AssertionCheckMeta,
  'kind' | 'family' | 'normative' | 'nbr' | 'aggregator' | 'version'
> = {
  kind: 'assertion',
  family: 'keyboard',
  normative: 'wcag',
  nbr: [],
  aggregator: false,
  // 1.0.1: espera a rolagem assentar após cada mudança de foco (settleScroll).
  version: '1.0.1',
};

export const UNDERSTANDING = (slug: string, title: string) => ({
  title: `WCAG 2.2 — Compreendendo o critério ${title}`,
  url: `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`,
});

export const INTERACTION_NOTE =
  'Executada em contexto descartável próprio, com a trava de navegação armada após o carregamento (navegações, janelas novas e requisições diferentes de GET/HEAD bloqueadas). Somente o documento principal; iframes não são inspecionados.';
