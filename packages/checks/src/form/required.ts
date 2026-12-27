import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { exposedFields, FORM_BASE, UNDERSTANDING } from './fields.js';

const MARKER = /\*|obrigat[oó]ri[oa]|required/i;
/** Negação explícita ("não obrigatório", "not required") não é indicador de obrigatoriedade. */
const NEGATED_MARKER =
  /\b(?:n[aã]o\s+(?:é\s+|e\s+)?obrigat[oó]ri[oa]|not\s+(?:a\s+)?required|isn'?t\s+required)\b/gi;

export const formRequiredCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    ...FORM_BASE,
    id: 'form-required',
    version: '1.1.0',
    title: 'Obrigatoriedade de campos (revisão)',
    description:
      'Compara indicadores visuais de obrigatoriedade com os atributos required/aria-required, para revisão humana.',
    method: [
      'Campos expostos (estado loaded): texto do rótulo, conteúdo de ::before/::after do rótulo e atributos required/aria-required.',
      '',
      '- **needs-review:** sempre que houver campos; ocorrências quando o indicador está só em pseudo-elemento (fora do nome acessível) sem atributo, quando o rótulo indica obrigatoriedade sem atributo, quando o atributo existe sem indicação no rótulo, ou quando o rótulo nega a obrigatoriedade ("não obrigatório") mas o atributo existe. Negação explícita sem atributo não é indicador.',
      '- **not-applicable:** nenhum campo. Indicação apenas por cor não é detectada. Nunca passed nem failed.',
    ].join('\n'),
    wcag: [
      { criterion: '3.3.2', level: 'A' },
      { criterion: '1.4.1', level: 'A' },
    ],
    severity: 'moderate',
    confidence: 'low',
    automationLevel: 'human-review-required',
    references: [UNDERSTANDING('labels-or-instructions', '3.3.2 Rótulos ou instruções')],
    applicability: 'Páginas com campos de formulário expostos, no estado loaded.',
    exceptions: [
      'Instrução geral ("todos os campos são obrigatórios") pode substituir a marcação campo a campo.',
    ],
    manualReview: ['Se a obrigatoriedade é transmitida em texto e programaticamente.'],
  },
  async run(ctx) {
    const fields = await exposedFields(ctx);
    if (fields.length === 0)
      return { status: 'not-applicable', reason: 'Nenhum campo de formulário exposto.' };
    const occurrences: OccurrenceInput[] = [];
    for (const f of fields) {
      const ev = {
        selector: f.selector,
        html: f.startTag,
        measurement: {
          name: 'rótulo',
          value: `${f.labelText}${f.pseudoMarker ? ` [pseudo: ${f.pseudoMarker}]` : ''}`,
        },
        reproductionStep:
          'Comparar rótulo visível, pseudo-elementos e atributos required/aria-required.',
      };
      const negatedMarker = NEGATED_MARKER.test(f.labelText);
      NEGATED_MARKER.lastIndex = 0;
      const textMarker = MARKER.test(f.labelText.replace(NEGATED_MARKER, ''));
      const pseudoMarker = MARKER.test(f.pseudoMarker);
      if (negatedMarker && f.required) {
        occurrences.push({
          cause: 'form-required-contradiction',
          message:
            'O rótulo nega a obrigatoriedade, mas o campo tem required ou aria-required: contradição para revisão.',
          evidence: ev,
        });
      } else if (pseudoMarker && !textMarker) {
        occurrences.push({
          cause: 'form-required-pseudo-only',
          message: `Indicador de obrigatoriedade só em pseudo-elemento (${f.pseudoMarker})${f.required ? '' : ', sem atributo required/aria-required'}.`,
          evidence: ev,
        });
      } else if (textMarker && !f.required) {
        occurrences.push({
          cause: 'form-required-no-attribute',
          message:
            'O rótulo indica obrigatoriedade, mas o campo não tem required nem aria-required.',
          evidence: ev,
        });
      } else if (f.required && !textMarker && !pseudoMarker) {
        occurrences.push({
          cause: 'form-required-no-visible-indicator',
          message: 'Campo obrigatório sem indicação no rótulo (pode haver instrução geral).',
          evidence: ev,
        });
      }
    }
    return {
      status: 'needs-review',
      reason:
        occurrences.length > 0
          ? `${occurrences.length} indício(s) em ${fields.length} campo(s).`
          : `${fields.length} campo(s), sem indícios. Ausência de indícios não é aprovação.`,
      occurrences,
    };
  },
};
