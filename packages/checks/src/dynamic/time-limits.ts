import type { AssertionCheck, AssertionOutcome, OccurrenceInput } from '@validador/core';
import {
  changedPairs,
  DYNAMIC_NOTE,
  dynamicMeta,
  OBSERVATION_WINDOW_MS,
  observeWindow,
  TWENTY_HOURS_S,
  understanding,
} from './shared.js';

const W = OBSERVATION_WINDOW_MS / 1000;

/**
 * Interpreta o atraso de `<meta http-equiv="refresh" content="N; url=...">` (segundos).
 * Fração sem zero inicial (".5") atualiza no Chromium e conta. Depois do
 * número só vale fim, espaço, ";" ou ",": letra colada ("5seconds", "5e1",
 * "5.5seconds") não atualiza e não é atraso; sem essa exigência a leitura
 * retrocederia e leria "5.5seconds" como 5.
 *
 * Pontos e dígitos seguintes ao número são consumidos, como no algoritmo
 * de refresh do HTML: "1..5; url=/destino" navega no Chromium com atraso
 * de 1 s, não é conteúdo sem atraso. Sem consumir o sufixo, o segundo
 * ponto barrava a leitura e o atraso sumia (null).
 *
 * A leitura é manual e linear, sem regex: o padrão anterior, dígitos
 * seguidos de `[.\d]*`, retrocedia quadraticamente numa entrada longa
 * inválida (`"1".repeat(n) + "x"`), repartindo os dígitos entre os dois
 * trechos a cada tentativa antes de barrar na letra.
 */
export function parseRefreshDelay(content: string): number | null {
  const digito = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
  let i = 0;
  while (i < content.length && /\s/.test(content[i] as string)) i += 1;
  const inicio = i;
  if (digito(content[i])) {
    while (digito(content[i])) i += 1;
    if (content[i] === '.') {
      i += 1;
      while (digito(content[i])) i += 1;
    }
  } else if (content[i] === '.' && digito(content[i + 1])) {
    i += 1;
    while (digito(content[i])) i += 1;
  } else {
    return null;
  }
  const fimDoNumero = i;
  // Sufixo de pontos/dígitos consumido sem contar para o atraso ("1..5").
  while (i < content.length && (content[i] === '.' || digito(content[i]))) i += 1;
  if (i < content.length && !/[\s;,]/.test(content[i] as string)) return null;
  return Number(content.slice(inicio, fimDoNumero));
}

export const timeLimitsCheck: AssertionCheck = {
  readOnly: true,
  meta: dynamicMeta({
    id: 'dynamic-time-limits',
    title: 'Limite de tempo sem controle (revisão)',
    description:
      'Registra meta refresh com atraso e textos de contagem regressiva que mudam sozinhos, para revisão humana do limite de tempo e dos mecanismos para desligar, ajustar ou estender.',
    method: [
      'No estado loaded, sem interação:',
      '',
      `- Lê <meta http-equiv="refresh"> do documento. Atraso maior que 0 e até 20 h é indício forte de limite de tempo (falhas documentadas F40 e F41); atraso maior que 20 h é registrado como exceção do critério; atraso 0 (redirecionamento imediato) não é limite de tempo e não é registrado.`,
      `- Compara textos curtos que lembram tempo (mm:ss, "N segundos/minutos") no início, no meio e no fim da janela de ${W} s compartilhada com dynamic-moving-content; texto que muda sozinho é registrado como possível contagem regressiva, com a leitura inicial e a primeira leitura diferente.`,
      '- **needs-review:** algum sinal encontrado. **not-verified:** nenhum sinal; timeouts de sessão por script não são observáveis sem esperar o tempo esgotar.',
      DYNAMIC_NOTE,
      'Decisão do supervisor (catálogo M3): esta regra não reprova, nem mesmo por meta refresh.',
    ].join('\n'),
    wcag: [{ criterion: '2.2.1', level: 'A' }],
    severity: 'serious',
    references: [
      understanding('timing-adjustable', '2.2.1 Ajustável por temporização'),
      {
        title: 'Falha F40: redirecionamento temporizado com meta refresh (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/failures/F40',
      },
      {
        title: 'Falha F41: atualização temporizada com meta refresh (W3C)',
        url: 'https://www.w3.org/WAI/WCAG22/Techniques/failures/F41',
      },
    ],
    applicability: 'Páginas com limite de tempo definido pelo conteúdo, no estado loaded.',
    exceptions: [
      'Tempo real (ex.: leilão), limite essencial ou maior que 20 horas.',
      'meta refresh com atraso 0 (redirecionamento imediato) não é limite de tempo.',
    ],
    manualReview: [
      'Se o limite existe, se o usuário pode desligar, ajustar ou estender (aviso com pelo menos 20 s) e se alguma exceção se aplica.',
      'Texto que muda e lembra tempo pode ser relógio, cronômetro ou placar, não limite de tempo.',
      'Timeouts de sessão iniciados por script e avisos que aparecem depois da janela não são observados.',
    ],
  }),

  async run(ctx): Promise<AssertionOutcome> {
    const refreshes = await ctx.page.evaluate(() =>
      Array.from(document.querySelectorAll('meta[http-equiv]'))
        .filter((m) => (m.getAttribute('http-equiv') ?? '').toLowerCase() === 'refresh')
        .map((m) => ({
          content: m.getAttribute('content') ?? '',
          startTag: `<${m.localName}${Array.from(m.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`,
        })),
    );
    const occurrences: OccurrenceInput[] = [];
    let immediate = 0;
    for (const r of refreshes) {
      const delay = parseRefreshDelay(r.content);
      if (delay === null) continue;
      if (delay === 0) {
        immediate += 1;
        continue;
      }
      const exempt = delay > TWENTY_HOURS_S;
      occurrences.push({
        cause: exempt ? 'meta-refresh-over-20h' : 'meta-refresh-delay',
        message: exempt
          ? `meta refresh com atraso de ${delay} s (mais de 20 h): exceção do critério, registrada para conferência.`
          : `meta refresh com atraso de ${delay} s: atualização ou redirecionamento temporizado sem controle do usuário (indício forte, F40/F41).`,
        evidence: {
          selector: 'meta[http-equiv="refresh"]',
          html: r.startTag,
          measurement: { name: 'atraso do meta refresh', value: delay, unit: 's' },
          threshold: '0 < atraso ≤ 20 h',
          reproductionStep: 'Ler o atributo content de <meta http-equiv="refresh">.',
          suggestion:
            'Remover a atualização automática ou oferecer controle para desligar, ajustar ou estender o tempo.',
        },
      });
    }
    const o = await observeWindow(ctx, false);
    for (const { before, after } of changedPairs(o, ['time-text'])) {
      if (before.text === after.text) continue;
      occurrences.push({
        cause: 'countdown-text',
        message: `Texto que lembra tempo mudou sozinho na janela de ${(o.windowMs / 1000).toFixed(1)} s: "${before.text.slice(0, 60)}" → "${after.text.slice(0, 60)}". Pode ser contagem regressiva.`,
        evidence: {
          selector: before.selector,
          html: before.startTag,
          measurement: {
            name: 'leituras (início → fim)',
            value: `${before.text.slice(0, 80)} → ${after.text.slice(0, 80)}`,
          },
          threshold: `intervalo de ${(o.windowMs / 1000).toFixed(1)} s`,
          reproductionStep: `Ler o texto do elemento no início, no meio e no fim da janela de ${W} s, sem interagir.`,
        },
      });
    }
    const note = immediate > 0 ? ` ${immediate} meta refresh com atraso 0 ignorado(s).` : '';
    if (occurrences.length === 0) {
      return {
        status: 'not-verified',
        reason: `Nenhum meta refresh com atraso nem contagem regressiva observada.${note} Ausência de sinal não é aprovação: timeouts por script não são observáveis.`,
      };
    }
    return {
      status: 'needs-review',
      reason: `${occurrences.length} sinal(is) de limite de tempo.${note} Conferir se há como desligar, ajustar ou estender.`,
      occurrences,
    };
  },
};
