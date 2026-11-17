import type { AssertionCheck } from '@validador/core';
import {
  AXE_CORE_VERSION,
  AXE_ENGINE,
  AXE_EXCLUDED_RULES,
  AXE_WCAG_RULES,
  axeOutcome,
  axeWcagCriteria,
  runAxeOnce,
} from './run-axe.js';

export const axeWcagCheck: AssertionCheck = {
  engine: AXE_ENGINE,
  states: ['loaded', 'menu-open', 'modal-open', 'form-empty-validated'],
  meta: {
    id: 'axe-wcag',
    kind: 'assertion',
    title: 'Regras axe-core WCAG A/AA',
    description: `Executa as ${AXE_WCAG_RULES.length} regras do axe-core ${AXE_CORE_VERSION} com tags WCAG A/AA (sem deprecated/experimental) e preserva o resultado original de cada regra.`,
    method: [
      `@axe-core/playwright com axe-core ${AXE_CORE_VERSION}: uma execução por unidade (página × estado × viewport), com as regras WCAG A/AA e de boa prática numa única chamada; os resultados são separados em axe-wcag e axe-best-practice. A unidade pesa 1 na cobertura, qualquer que seja o número de regras.`,
      '',
      '- Por regra: violations → failed; incomplete → needs-review; erro ou regra prevista ausente da resposta → not-verified; passes → passed; sem nós aplicáveis → not-applicable. Nós de violations e de incomplete da mesma regra são mantidos.',
      '- Unidade: failed se houver ao menos uma violação (completude partial se houver inconclusivos ou erros); needs-review se não houver violação e houver incomplete; not-verified se alguma regra não concluiu; passed só com completude complete; not-applicable se todas forem inaplicáveis.',
      `- Excluídas: ${AXE_EXCLUDED_RULES.join(', ')} (AAA-only, obsoletas, deprecated e experimental).`,
      '- Critérios AAA de uma regra A/AA (2.1.3 em scrollable-region-focusable) ficam só nas tags originais.',
    ].join('\n'),
    family: 'axe',
    normative: 'wcag',
    wcag: axeWcagCriteria(),
    nbr: [],
    severity: 'serious',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    aggregator: true,
    references: [
      {
        title: `axe-core ${AXE_CORE_VERSION} — regras`,
        url: 'https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md',
      },
      { title: 'WCAG 2.2 (W3C)', url: 'https://www.w3.org/TR/WCAG22/' },
    ],
    applicability: 'Toda página HTML carregada, em todos os estados alcançados e viewports.',
    version: '1.0.0',
    exceptions: [
      'Não cobre toda a WCAG e não substitui revisão humana.',
      'Resultados incomplete não são prova de conformidade nem de falha.',
      `Até 25 nós por regra e unidade são guardados como ocorrência; os demais são contados em subResults[].nodesOmitted.`,
    ],
    manualReview: [
      'Itens incomplete do axe exigem verificação humana.',
      'Critérios sem regra automatizada no axe (ex.: qualidade de alternativas, ordem de leitura) não são avaliados.',
    ],
  },
  async run(ctx) {
    return axeOutcome(await runAxeOnce(ctx), AXE_WCAG_RULES, 'axe-core WCAG A/AA', ctx.unitId);
  },
};
