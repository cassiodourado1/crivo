import type { AssertionCheck, OccurrenceInput } from '@validador/core';
import { FORM_BASE, UNDERSTANDING } from './fields.js';

interface InvalidField {
  selector: string;
  startTag: string;
  ariaInvalid: string | null;
  associatedText: string;
  nativeMessage: string;
}

export const formErrorsCheck: AssertionCheck = {
  readOnly: true,
  states: ['form-empty-validated'],
  meta: {
    ...FORM_BASE,
    id: 'form-errors',
    title: 'Identificação e anúncio de erros de formulário (revisão)',
    description:
      'Inventaria, após a validação nativa sem envio, como os erros são identificados, descritos e anunciados, para revisão humana.',
    method: [
      'No estado form-empty-validated (somente form.reportValidity(), sem envio, contexto descartável): campos inválidos, aria-invalid, texto associado (aria-describedby/aria-errormessage), regiões vivas (role="alert"/"status", aria-live) com conteúdo e a mensagem nativa do navegador.',
      '',
      '- **needs-review:** sempre que o estado for alcançado, com o inventário. Uso só da mensagem nativa e ausência de região viva são registrados como informação, não como falha.',
      '- Estado não alcançado: not-verified com o motivo do M1. Validação feita por JavaScript no envio não é observada (nunca há envio). Nunca passed nem failed.',
    ].join('\n'),
    wcag: [
      { criterion: '3.3.1', level: 'A' },
      { criterion: '3.3.3', level: 'AA' },
      { criterion: '4.1.3', level: 'AA' },
    ],
    severity: 'serious',
    confidence: 'low',
    automationLevel: 'human-review-required',
    references: [
      UNDERSTANDING('error-identification', '3.3.1 Identificação do erro'),
      UNDERSTANDING('status-messages', '4.1.3 Mensagens de status'),
    ],
    applicability: 'Páginas em que o estado form-empty-validated foi alcançado.',
    exceptions: [
      'A mensagem nativa do navegador pode identificar o erro; região viva não é exigida em todos os casos.',
    ],
    manualReview: [
      'Se o erro é identificado em texto, descrito com sugestão de correção e anunciado por tecnologias assistivas.',
    ],
  },
  async run(ctx) {
    const data = await ctx.page.evaluate(() => {
      const text = (n: Element | null) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
      const start = (e: Element) =>
        `<${e.localName}${Array.from(e.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
      const invalid = Array.from(document.querySelectorAll(':invalid')).filter(
        (e) => !(e instanceof HTMLFormElement) && !(e instanceof HTMLFieldSetElement),
      );
      const fields = invalid.slice(0, 30).map((e) => {
        const ids = [
          ...(e.getAttribute('aria-describedby') ?? '').split(/\s+/),
          ...(e.getAttribute('aria-errormessage') ?? '').split(/\s+/),
        ].filter(Boolean);
        return {
          selector: e.id ? `#${CSS.escape(e.id)}` : e.localName,
          startTag: start(e),
          ariaInvalid: e.getAttribute('aria-invalid'),
          associatedText: ids
            .map((id) => text(document.getElementById(id)))
            .filter(Boolean)
            .join(' ')
            .slice(0, 200),
          nativeMessage: ((e as HTMLInputElement).validationMessage ?? '').slice(0, 200),
        };
      });
      const live = Array.from(
        // role/aria-live são tokens ARIA sem distinção de caixa: sem o `i`,
        // role="ALERT" escapa e aria-live="OFF" conta como região viva.
        document.querySelectorAll(
          '[role="alert" i], [role="status" i], [aria-live]:not([aria-live="off" i])',
        ),
      )
        .map(text)
        .filter(Boolean);
      return { fields, live: live.join(' | ').slice(0, 300) };
    });
    const occurrences: OccurrenceInput[] = (data.fields as InvalidField[]).map((f) => ({
      cause: f.associatedText ? 'form-error-associated' : 'form-error-native-only',
      message: f.associatedText
        ? `Campo inválido com texto de erro associado ("${f.associatedText.slice(0, 80)}")${f.ariaInvalid !== null && f.ariaInvalid !== '' && f.ariaInvalid.toLowerCase() !== 'false' ? ' e aria-invalid' : ''}.`
        : `Campo inválido sem texto de erro associado; há a mensagem nativa ("${f.nativeMessage.slice(0, 80)}"). Isso não é falha por si só.`,
      evidence: {
        selector: f.selector,
        html: f.startTag,
        measurement: { name: 'mensagem nativa', value: f.nativeMessage },
        reproductionStep:
          'Validar o formulário vazio com reportValidity() (sem envio) e inspecionar o campo.',
      },
    }));
    return {
      status: 'needs-review',
      reason: `${data.fields.length} campo(s) inválido(s) após a validação nativa; região viva com conteúdo: ${data.live ? `"${data.live.slice(0, 80)}"` : 'nenhuma (não é falha por si só)'}. Identificação, descrição e anúncio dependem de revisão humana.`,
      occurrences,
      evidence: [
        {
          measurement: { name: 'regiões vivas', value: data.live || null },
          reproductionStep: 'Inspecionar role="alert"/"status" e aria-live após a validação.',
        },
      ],
    };
  },
};
