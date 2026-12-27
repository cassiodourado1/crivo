import type { AssertionCheck } from '@validador/core';
import { FORM_BASE, UNDERSTANDING } from './fields.js';

export const CAPTCHA_SIGNAL = /captcha|n[aã]o sou um rob[oô]|i'?m not a robot/i;
/**
 * Menção negada ("sem captcha", "não usa captcha", "captcha desativado") não
 * é sinal de desafio. A negação vale para a ocorrência que ela acompanha,
 * não para o texto inteiro: "Sem CAPTCHA no cadastro. Resolva o CAPTCHA
 * para entrar." mantém o sinal da segunda menção.
 */
export const CAPTCHA_NEGATED_BEFORE =
  /(?:\bsem\b(?:\s+(?:uso\s+de|nenhum\w*))?|\bno\b|\bwithout\b|\bnenhum\w*\b|n[aã]o\s+(?:usa|utiliza|h[aá]|existe|possui|requer|exige|pede))(?:\s+(?:o|a|um|uma|the))?[\s_-]*$/i;
export const CAPTCHA_NEGATED_AFTER =
  /^[\s_:-]*(?:desativad\w*|disabled|removid\w*|off\b|n[aã]o\s+(?:[eé]\s+)?(?:usad\w*|utilizad\w*|necess[aá]ri\w*|exigid\w*))/i;
const CAPTCHA_ROBOT = /n[aã]o sou um rob[oô]|i'?m not a robot/i;

export const formCaptchaCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    ...FORM_BASE,
    id: 'form-captcha',
    version: '1.1.0',
    title: 'Desafios e CAPTCHA (revisão)',
    description:
      'Procura sinais genéricos de CAPTCHA para revisão humana do 3.3.8. Não tenta resolver desafios.',
    method: [
      'No estado loaded: "captcha" em title, name, id, classe, src, aria-label ou alt de iframes, imagens, campos e contêineres, e textos como "não sou um robô". Menção negada ("sem captcha", "não usa captcha", "captcha desativado") não conta como sinal, mas a negação vale só para aquela menção: outra menção positiva no mesmo texto conta. Sem listas de fornecedores.',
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
        const negatedBefore = new RegExp(patterns.negatedBefore, 'i');
        const negatedAfter = new RegExp(patterns.negatedAfter, 'i');
        const robot = new RegExp(patterns.robot, 'i');
        // Cada menção a "captcha" é julgada no seu trecho: negada só se a
        // negação a acompanha na mesma oração (antes) ou logo depois dela.
        const isSignal = (value: string) => {
          if (robot.test(value)) return true;
          for (const match of value.matchAll(/captcha/gi)) {
            const before = value.slice(0, match.index);
            const clause = before.slice(
              Math.max(
                ...['.', ';', ',', '!', '?', '\n'].map((sep) => before.lastIndexOf(sep) + 1),
              ),
            );
            const after = value.slice(match.index + match[0].length);
            if (!negatedBefore.test(clause) && !negatedAfter.test(after)) return true;
          }
          return false;
        };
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
        negatedBefore: CAPTCHA_NEGATED_BEFORE.source,
        negatedAfter: CAPTCHA_NEGATED_AFTER.source,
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
