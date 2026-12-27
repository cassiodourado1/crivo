import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { exposedFields, FORM_BASE, UNDERSTANDING } from './fields.js';

export const formAccessibleNameCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    ...FORM_BASE,
    // 1.1.0: campo com nome só de símbolos entra em revisão, sem suprimir a origem do nome.
    version: '1.1.0',
    id: 'form-accessible-name',
    title: 'Campo de formulário com nome acessível',
    description:
      'Verifica, pelo nome calculado pelo navegador, se cada campo exposto tem nome acessível e se esse nome vem de rótulo, aria-label ou aria-labelledby, e não só de placeholder ou title.',
    method: [
      'Árvore de acessibilidade do Chromium no estado loaded: campos com papel textbox, searchbox, combobox, listbox, checkbox, radio, spinbutton, slider ou switch; origem do nome lida no DOM (aria-labelledby, aria-label, label associado, placeholder, title).',
      '',
      '- **failed:** campo exposto com nome calculado vazio (4.1.2).',
      '- **needs-review:** nome vindo só de placeholder ou title (3.3.2: pode não ser rótulo nem instrução suficientes), ou nome só de símbolos/pontuação, sem letra nem número. Os dois indícios podem coexistir no mesmo campo (ex.: placeholder="*") e são registrados juntos, contando o campo uma vez.',
      '- **passed:** todos os campos com nome de rótulo, aria-label ou aria-labelledby; a adequação do texto é revisão manual.',
      '- **not-applicable:** nenhum campo exposto (campos ocultos ou type="hidden" não são expostos).',
    ].join('\n'),
    wcag: [
      { criterion: '3.3.2', level: 'A' },
      { criterion: '4.1.2', level: 'A' },
    ],
    severity: 'critical',
    confidence: 'high',
    automationLevel: 'conclusive-capable',
    references: [
      UNDERSTANDING('labels-or-instructions', '3.3.2 Rótulos ou instruções'),
      UNDERSTANDING('name-role-value', '4.1.2 Nome, função, valor'),
    ],
    applicability: 'Páginas com campos de formulário expostos, no estado loaded.',
    exceptions: ['Somente o documento principal; campos em iframes não são avaliados.'],
    manualReview: ['Se o rótulo descreve o campo e se há instruções quando necessárias.'],
  },
  async run(ctx) {
    const fields = await exposedFields(ctx);
    if (fields.length === 0)
      return {
        status: 'not-applicable',
        reason: 'Nenhum campo de formulário exposto à árvore de acessibilidade.',
      };
    const occurrences: OccurrenceInput[] = [];
    let missing = 0;
    let reviewFields = 0;
    for (const f of fields) {
      const ev = {
        selector: f.selector,
        html: f.startTag,
        measurement: { name: 'nome acessível', value: f.name },
        reproductionStep: 'Inspecionar o nome calculado do campo na árvore de acessibilidade.',
      };
      if (f.name === '') {
        missing += 1;
        occurrences.push({
          cause: 'form-missing-name',
          message: `Campo (${f.role}) sem nome acessível.`,
          evidence: {
            ...ev,
            suggestion: 'Associe um <label> ao campo ou use aria-label/aria-labelledby.',
          },
        });
      } else {
        // Indícios independentes: nome só de símbolos vindo só de placeholder
        // ou title (ex.: placeholder="*") gera as duas ocorrências, mas o
        // campo conta uma vez no resumo.
        let review = false;
        if (!/[\p{L}\p{N}]/u.test(f.name)) {
          review = true;
          occurrences.push({
            cause: 'form-symbol-only-name',
            message: `O nome do campo é só símbolos ("${f.name.slice(0, 60)}"), sem letra nem número.`,
            evidence: {
              ...ev,
              suggestion: 'Dê ao campo um rótulo em texto que diga o que preencher.',
            },
          });
        }
        if (f.nameSource === 'placeholder' || f.nameSource === 'title') {
          review = true;
          occurrences.push({
            cause: `form-name-${f.nameSource}-only`,
            message: `O nome do campo vem só de ${f.nameSource} ("${f.name.slice(0, 60)}").`,
            evidence: ev,
          });
        }
        if (review) reviewFields += 1;
      }
    }
    const summary = `${fields.length} campo(s): ${missing} sem nome, ${reviewFields} para revisão de nome.`;
    if (missing > 0)
      return {
        status: 'failed',
        completeness: reviewFields > 0 ? 'partial' : 'complete',
        reason: summary,
        occurrences,
      };
    if (occurrences.length > 0) return { status: 'needs-review', reason: summary, occurrences };
    return {
      status: 'passed',
      reason: `${summary} Todos com nome de rótulo, aria-label ou aria-labelledby; adequação do texto não avaliada.`,
      evidence: [
        {
          measurement: { name: 'campos', value: fields.length },
          reproductionStep: 'Listar os campos expostos e a origem do nome.',
        },
      ],
    };
  },
};
