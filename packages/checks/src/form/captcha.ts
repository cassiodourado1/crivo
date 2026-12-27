import type { AssertionCheck } from '@validador/core';
import { FORM_BASE, UNDERSTANDING } from './fields.js';

export const CAPTCHA_SIGNAL = /captcha|n[aã]o sou um rob[oô]|i'?m not a robot/i;
/** Menção negada ("sem captcha", "não usa captcha") não é sinal de desafio. */
export const CAPTCHA_NEGATED =
  /(?:\bsem\b|\bno\b|\bwithout\b|\bnenhum\w*\b|n[aã]o\s+(?:usa|utiliza|h[aá]|existe|possui))[\s_-]*captcha\b|captcha[\s_-]*(?:desativad\w*|disabled|removid\w*|off\b|n[aã]o\s+(?:[eé]\s+)?(?:usad\w*|utilizad\w*|necess[aá]ri\w*))/i;
const CAPTCHA_ROBOT = /n[aã]o sou um rob[oô]|i'?m not a robot/i;

export const formCaptchaCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    ...FORM_BASE,
    id: 'form-captcha',
    title: 'Desafios e CAPTCHA (revisão)',
    description:
      'Procura sinais genéricos de CAPTCHA para revisão humana do 3.3.8. Não tenta resolver desafios.',
    method: [
      'No estado loaded: "captcha" em title, name, id, classe, src, aria-label ou alt de iframes, imagens, campos e contêineres, e textos como "não sou um robô". Menção negada ("sem captcha", "não usa captcha", "captcha desativado") não conta como sinal. Sem listas de fornecedores.',
      '',
      '- **needs-review:** sinal encontrado (as alternativas exigem julgamento).',
      '- **not-applicable:** a página não tem formulário, campo nem iframe (nenhum mecanismo onde um desafio pudesse estar no estado carregado).',
      '- **not-verified:** há formulário, campo ou iframe, mas nenhum sinal: a detecção por sinais não demonstra ausência de desafio (pode surgir após envio ou estar num iframe sem esses termos).',
    ].join('\n'),
    wcag: [{ criterion: '3.3.8', level: 'AA' }],
    severity: 'serious',
    confidence: 'low',
    automationLevel: 'human-review-required',
    references: [
      UNDERSTANDING('accessible-authentication-minimum', '3.3.8 Autenticação acessível (mínimo)'),
    ],
    applicability: 'Páginas com formulários, campos ou iframes, no estado loaded.',
    exceptions: ['Reconhecimento de objetos e de conteúdo pessoal são exceções do 3.3.8.'],
    manualReview: ['Se há alternativa ao desafio que não dependa de teste cognitivo.'],
  },
  async run(ctx) {
    const data = await ctx.page.evaluate(
      (patterns) => {
        const re = new RegExp(patterns.signal, 'i');
        const negated = new RegExp(patterns.negated, 'i');
        const robot = new RegExp(patterns.robot, 'i');
        const isSignal = (value: string) =>
          robot.test(value) || (re.test(value) && !negated.test(value));
        const attrs = ['title', 'name', 'id', 'class', 'src', 'aria-label', 'alt'];
        const hits: { selector: string; startTag: string; signal: string }[] = [];
        for (const e of Array.from(
          document.querySelectorAll('iframe, img, input, div, span, section, form, label, p'),
        )) {
          if (hits.length >= 10) break;
          const attr = attrs.find((a) => isSignal(e.getAttribute(a) ?? ''));
          const own = e.childElementCount === 0 ? (e.textContent ?? '').trim() : '';
          if (attr || isSignal(own)) {
            hits.push({
              selector: e.id ? `#${CSS.escape(e.id)}` : e.localName,
              startTag: `<${e.localName}${Array.from(e.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`,
              signal: attr
                ? `${attr}="${(e.getAttribute(attr) ?? '').slice(0, 60)}"`
                : `texto "${own.slice(0, 60)}"`,
            });
          }
        }
        return {
          hits,
          mechanisms: document.querySelectorAll('form, input, textarea, select, iframe, frame')
            .length,
        };
      },
      {
        signal: CAPTCHA_SIGNAL.source,
        negated: CAPTCHA_NEGATED.source,
        robot: CAPTCHA_ROBOT.source,
      },
    );
    if (data.hits.length > 0) {
      return {
        status: 'needs-review',
        reason: `${data.hits.length} sinal(is) de desafio/CAPTCHA. Alternativas dependem de revisão humana.`,
        occurrences: data.hits.map((h) => ({
          cause: 'form-captcha-signal',
          message: `Sinal de CAPTCHA: ${h.signal}.`,
          evidence: {
            selector: h.selector,
            html: h.startTag,
            reproductionStep: 'Procurar sinais de CAPTCHA no documento.',
          },
        })),
      };
    }
    return data.mechanisms === 0
      ? {
          status: 'not-applicable',
          reason: 'A página não tem formulário, campo nem iframe no estado carregado.',
        }
      : {
          status: 'not-verified',
          reason: `Nenhum sinal de CAPTCHA, mas há ${data.mechanisms} formulário(s)/campo(s)/iframe(s): a detecção por sinais não demonstra ausência de desafio.`,
        };
  },
};
