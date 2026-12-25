import type { AssertionCheck } from '@validador/core';
import { FORM_BASE, UNDERSTANDING } from './fields.js';

export const formPastePasswordCheck: AssertionCheck = {
  readOnly: true,
  loadWait: 'readiness',
  meta: {
    ...FORM_BASE,
    id: 'form-paste-password',
    title: 'Autenticação e campos de senha (revisão)',
    description:
      'Inventaria campos de senha para revisão humana do 3.3.8. Não testa colagem: sem método validado, nenhum indício de bloqueio é gerado.',
    method: [
      'No estado loaded, lista input[type="password"] do documento principal com autocomplete e formulário. Nenhum valor é digitado e nada é enviado. Um evento paste sintético sem mudança de valor não demonstra bloqueio de colagem, por isso não é usado.',
      '',
      '- **needs-review:** há campo de senha (inventário; ausência de indícios continua needs-review).',
      '- **not-applicable:** nenhum campo de senha no documento principal e nenhum iframe ou shadow root aberto que pudesse contê-lo.',
      '- **not-verified:** nenhum campo de senha encontrado, mas há iframes ou shadow roots que o método não inspeciona.',
    ].join('\n'),
    wcag: [{ criterion: '3.3.8', level: 'AA' }],
    severity: 'serious',
    confidence: 'low',
    automationLevel: 'human-review-required',
    references: [
      UNDERSTANDING('accessible-authentication-minimum', '3.3.8 Autenticação acessível (mínimo)'),
    ],
    applicability: 'Páginas com campos de senha, no estado loaded.',
    exceptions: [
      'Alternativa sem teste cognitivo, mecanismo de ajuda, reconhecimento de objetos ou de conteúdo pessoal.',
    ],
    manualReview: [
      'Se a colagem e gerenciadores de senha funcionam e se há alternativa sem teste cognitivo.',
    ],
  },
  async run(ctx) {
    const data = await ctx.page.evaluate(() => ({
      fields: Array.from(document.querySelectorAll('input[type="password" i]'))
        .slice(0, 20)
        .map((e) => ({
          selector: e.id ? `#${CSS.escape(e.id)}` : 'input[type="password"]',
          startTag: `<${e.localName}${Array.from(e.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`,
          autocomplete: e.getAttribute('autocomplete'),
        })),
      hidden:
        document.querySelectorAll('iframe, frame').length +
        Array.from(document.querySelectorAll('*')).filter((e) => e.shadowRoot).length,
    }));
    if (data.fields.length === 0) {
      return data.hidden > 0
        ? {
            status: 'not-verified',
            reason: `Nenhum campo de senha no documento principal, mas há ${data.hidden} iframe(s)/shadow root(s) não inspecionados: inaplicabilidade não demonstrada.`,
          }
        : {
            status: 'not-applicable',
            reason: 'Nenhum campo de senha no documento principal, sem iframes nem shadow roots.',
          };
    }
    return {
      status: 'needs-review',
      reason: `${data.fields.length} campo(s) de senha. A colagem não é testada (sem método validado); a autenticação acessível depende de revisão humana.`,
      occurrences: data.fields.map((f) => ({
        cause: 'form-password-field',
        message: `Campo de senha (autocomplete=${f.autocomplete ? `"${f.autocomplete}"` : 'ausente'}).`,
        evidence: {
          selector: f.selector,
          html: f.startTag,
          measurement: { name: 'autocomplete', value: f.autocomplete },
          reproductionStep: 'Listar os campos de senha sem digitar nem enviar.',
        },
      })),
    };
  },
};
