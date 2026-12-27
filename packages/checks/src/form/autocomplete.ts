import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { exposedFields, FORM_BASE, UNDERSTANDING } from './fields.js';

/** Finalidades do critério 1.3.5 inferidas por pistas de nome/id/rótulo/tipo (pt-BR e en). */
export const PERSONAL_PURPOSES: readonly [string, RegExp][] = [
  ['nome', /\b(nome|name|full.?name|given.?name|family.?name|sobrenome)\b/],
  ['e-mail', /\b(e-?mail)\b/],
  ['telefone', /\b(telefone|celular|fone|whats(app)?|phone|tel)\b/],
  ['endereço', /\b(endere[cç]o|logradouro|address|street|rua)\b/],
  ['CEP', /\b(cep|postal|zip)\b/],
  ['cidade', /\b(cidade|city|munic[ií]pio)\b/],
  ['data de nascimento', /\b(nascimento|birth|bday|data.?nasc)\b/],
  ['organização', /\b(empresa|organiza[cç][aã]o|organization|company)\b/],
];

/**
 * Documentos sem token de autocomplete no 1.3.5 (CPF, CNPJ, RG, passaporte)
 * costumam usar type="tel" só pelo teclado numérico. Só nesse tipo a pista de
 * documento sem pista de telefone vence, para não classificar CPF como
 * telefone; type="email" name="email_documento" continua sendo e-mail.
 */
const DOCUMENT_HINT = /\b(cpf|cnpj|rg|documento|passaporte|passport)\b/;
const PHONE_HINT = /\b(telefone|celular|fone|whats(app)?|phone)\b/;

export const formAutocompleteCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    ...FORM_BASE,
    id: 'form-autocomplete',
    title: 'Finalidade de campos de dados pessoais (revisão)',
    description:
      'Lista campos que parecem pedir dados pessoais do usuário sem autocomplete adequado, para revisão humana.',
    method: [
      `Campos de texto expostos (estado loaded) cujas pistas (name, id, rótulo, placeholder, type) indicam finalidade da lista do 1.3.5: ${PERSONAL_PURPOSES.map((p) => p[0]).join(', ')}; type="email"/"tel" também contam.`,
      '',
      '- **needs-review:** sempre que houver campos; candidatos sem autocomplete ou com autocomplete="off" viram ocorrências. Sem candidatos continua needs-review (ausência de indícios não é aprovação).',
      '- **not-applicable:** nenhum campo exposto. Tokens inválidos ficam com o axe (autocomplete-valid). Nunca passed nem failed.',
    ].join('\n'),
    wcag: [{ criterion: '1.3.5', level: 'AA' }],
    severity: 'moderate',
    confidence: 'low',
    automationLevel: 'human-review-required',
    references: [
      UNDERSTANDING('identify-input-purpose', '1.3.5 Identificar a finalidade da entrada'),
    ],
    applicability: 'Páginas com campos de formulário expostos, no estado loaded.',
    exceptions: [
      'Campos que não pedem dado do próprio usuário (ex.: e-mail de um destinatário) não são abrangidos.',
    ],
    manualReview: [
      'Se o campo pede dado do próprio usuário e se o token de autocomplete é o adequado.',
    ],
  },
  async run(ctx) {
    const fields = (await exposedFields(ctx)).filter((f) =>
      ['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(f.role),
    );
    if (fields.length === 0)
      return { status: 'not-applicable', reason: 'Nenhum campo de texto exposto.' };
    const occurrences: OccurrenceInput[] = [];
    for (const f of fields) {
      const type = (f.type ?? '').toLowerCase();
      const purpose =
        type === 'tel' && DOCUMENT_HINT.test(f.hints) && !PHONE_HINT.test(f.hints)
          ? undefined
          : type === 'email'
            ? 'e-mail'
            : type === 'tel'
              ? 'telefone'
              : PERSONAL_PURPOSES.find(([, re]) => re.test(f.hints))?.[0];
      if (!purpose) continue;
      const ac = (f.autocomplete ?? '').trim().toLowerCase();
      if (ac && ac !== 'off' && ac !== 'on') continue;
      occurrences.push({
        cause: 'form-autocomplete-missing',
        message: `Campo que parece pedir ${purpose} ${ac ? `com autocomplete="${ac}"` : 'sem autocomplete'}; verifique se é dado do próprio usuário.`,
        evidence: {
          selector: f.selector,
          html: f.startTag,
          measurement: { name: 'autocomplete', value: f.autocomplete },
          reproductionStep: 'Inspecionar as pistas do campo e o atributo autocomplete.',
        },
      });
    }
    return {
      status: 'needs-review',
      reason:
        occurrences.length > 0
          ? `${occurrences.length} candidato(s) entre ${fields.length} campo(s) de texto.`
          : `${fields.length} campo(s) de texto, sem candidatos pelas pistas. Ausência de indícios não é aprovação.`,
      occurrences,
    };
  },
};
