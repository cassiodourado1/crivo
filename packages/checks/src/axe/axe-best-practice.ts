import type { AssertionCheck } from '@validador/core';
import {
  AXE_BEST_PRACTICE_RULES,
  AXE_CORE_VERSION,
  AXE_ENGINE,
  axeOutcome,
  runAxeOnce,
} from './run-axe.js';

export const axeBestPracticeCheck: AssertionCheck = {
  engine: AXE_ENGINE,
  states: ['loaded', 'menu-open', 'modal-open', 'form-empty-validated'],
  meta: {
    id: 'axe-best-practice',
    kind: 'assertion',
    title: 'Regras axe-core de boa prática',
    description: `Executa as ${AXE_BEST_PRACTICE_RULES.length} regras de boa prática do axe-core ${AXE_CORE_VERSION} (sem deprecated/experimental). Fora da cobertura WCAG e de qualquer nota.`,
    method:
      'Mesma execução do axe-core usada por axe-wcag (uma por unidade), filtrada para as regras com tag best-practice. Mapeamento de status por regra e por unidade igual ao de axe-wcag.',
    family: 'axe',
    normative: 'best-practice',
    wcag: [],
    nbr: [],
    severity: 'moderate',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    aggregator: true,
    references: [
      {
        title: `axe-core ${AXE_CORE_VERSION} — regras`,
        url: 'https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md',
      },
    ],
    applicability: 'Toda página HTML carregada, em todos os estados alcançados e viewports.',
    version: '1.0.0',
    exceptions: ['Boa prática não é critério WCAG: uma falha aqui não é violação normativa.'],
    manualReview: ['Itens incomplete do axe exigem verificação humana.'],
  },
  async run(ctx) {
    return axeOutcome(
      await runAxeOnce(ctx),
      AXE_BEST_PRACTICE_RULES,
      'axe-core boa prática',
      ctx.unitId,
    );
  },
};
