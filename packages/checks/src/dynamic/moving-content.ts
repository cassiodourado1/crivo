import type {
  AssertionCheck,
  AssertionOutcome,
  EvidenceInput,
  OccurrenceInput,
} from '@validador/core';
import {
  changedPairs,
  DYNAMIC_NOTE,
  dynamicMeta,
  MOVEMENT_LIMIT_MS,
  OBSERVATION_WINDOW_MS,
  observeWindow,
  PAUSE_CONTROL,
  understanding,
  type Observation,
} from './shared.js';

const W = OBSERVATION_WINDOW_MS / 1000;

/** Controle de pausa associado: dentro do elemento ou num ancestral próximo comum. */
function controlFor(o: Observation, selector: string): string | null {
  const c = o.pauseControls.find(
    (p) =>
      p.selector.startsWith(`${selector} >`) ||
      p.scope.some((s) => selector === s || selector.startsWith(`${s} >`)),
  );
  return c ? `"${c.label}" (${c.selector})` : null;
}

export const movingContentCheck: AssertionCheck = {
  readOnly: true,
  meta: dynamicMeta({
    id: 'dynamic-moving-content',
    version: '1.1.0',
    title: 'Movimento automático sem pausa (revisão)',
    description:
      'Observa, sem interação, carrosséis, animações longas ou infinitas, marquee e vídeos em autoplay com loop durante uma janela fixa, e registra se há controle de pausa próximo, para revisão humana.',
    method: [
      `No estado loaded, sem interação, observa a página por uma janela fixa de ${W} s (compartilhada com dynamic-time-limits). O início da janela é registrado em relação ao início da navegação.`,
      '',
      '- Carrosséis: elementos com aria-roledescription carousel/carrossel ou classes carousel, carrossel, slider, swiper, slick, ticker, marquee, e seus filhos diretos; há movimento quando transform, rolagem, texto visível ou filhos ocultos mudam sozinhos entre a leitura inicial e as leituras no meio e no fim da janela (conteúdo cíclico que volta ao estado inicial no fim ainda é detectado pela leitura do meio, salvo se o ciclo coincidir também com ela).',
      `- Animações (document.getAnimations(), CSS e Web Animations) em execução ao fim da janela, infinitas ou com duração total maior que ${MOVEMENT_LIMIT_MS / 1000} s; elementos <marquee>; <video> com autoplay e loop em reprodução.`,
      `- Controle de pausa: botão ou link cujo texto, aria-label ou title corresponda a ${PAUSE_CONTROL.source}, dentro do elemento ou sob um dos três ancestrais mais próximos do controle.`,
      '- **needs-review:** algum movimento observado, com ou sem controle (o controle precisa ser conferido). **not-verified:** nada observado na janela (movimento que começa depois, por canvas, por requestAnimationFrame sem mudança nos candidatos, ou em iframes não é detectado).',
      DYNAMIC_NOTE,
    ].join('\n'),
    wcag: [{ criterion: '2.2.2', level: 'A' }],
    severity: 'serious',
    references: [understanding('pause-stop-hide', '2.2.2 Pausar, parar, ocultar')],
    applicability:
      'Páginas com conteúdo que se move, pisca, rola ou se atualiza automaticamente, no estado loaded.',
    exceptions: [
      'Movimento essencial para a atividade.',
      `Movimento que começa automaticamente e termina em até ${MOVEMENT_LIMIT_MS / 1000} s (animações com duração total finita até esse limite não são registradas).`,
      'Indicadores de carregamento curtos: animações pequenas (até 64×64 px) ou dentro de aria-busy/progressbar/status são registradas com causa própria, para revisão.',
    ],
    manualReview: [
      'Se o movimento dura mais de 5 s, se é apresentado junto de outro conteúdo e se há mecanismo para pausar, parar ou ocultar (o controle encontrado pode não funcionar).',
      'Movimento que começa depois da janela, após rolagem ou interação não é observado.',
      'prefers-reduced-motion não é aplicado nesta regra (ver layout-reduced-motion).',
    ],
  }),

  async run(ctx): Promise<AssertionOutcome> {
    const o = await observeWindow(ctx, true);
    const occurrences: OccurrenceInput[] = [];
    const window = `janela de ${(o.windowMs / 1000).toFixed(1)} s iniciada ${(o.startedAtMs / 1000).toFixed(1)} s após o início da navegação`;
    const control = (selector: string) => {
      const c = controlFor(o, selector);
      return c
        ? `controle de pausa encontrado: ${c}`
        : 'nenhum controle de pausa reconhecido próximo';
    };
    // Carrosséis: reporta o contêiner (ou o filho, se o contêiner não mudou).
    const changed = changedPairs(o, ['carousel', 'carousel-part']);
    const reported = new Set<string>();
    for (const { before, after } of changed) {
      if ([...reported].some((r) => before.selector.startsWith(`${r} >`))) continue;
      reported.add(before.selector);
      const what = [
        before.transform !== after.transform ? 'transform' : '',
        before.scrollLeft !== after.scrollLeft || before.scrollTop !== after.scrollTop
          ? 'rolagem'
          : '',
        before.text !== after.text ? 'texto visível' : '',
        before.hiddenChildren !== after.hiddenChildren ? 'filhos ocultos' : '',
      ]
        .filter(Boolean)
        .join(', ');
      occurrences.push({
        cause: 'auto-advancing-carousel',
        message: `Conteúdo mudou sozinho na ${window} (${what}); ${control(before.selector)}.`,
        evidence: {
          selector: before.selector,
          html: before.startTag,
          measurement: { name: 'propriedades alteradas sem interação', value: what },
          threshold: `${MOVEMENT_LIMIT_MS / 1000} s`,
          reproductionStep: `Comparar transform, rolagem, texto e filhos ocultos no início, no meio e no fim da ${window}, sem interagir.`,
        },
      });
    }
    const seenAnim = new Set<string>();
    for (const a of o.animations) {
      if (a.totalMs !== null && a.totalMs <= MOVEMENT_LIMIT_MS) continue;
      if (seenAnim.has(a.selector) || [...reported].some((r) => a.selector.startsWith(r))) continue;
      seenAnim.add(a.selector);
      const loading = a.small || a.busy;
      const duration =
        a.totalMs === null
          ? `infinita (ciclo de ${a.durationMs ?? '?'} ms)`
          : `${(a.totalMs / 1000).toFixed(1)} s`;
      occurrences.push({
        cause: loading ? 'possible-loading-indicator' : 'long-animation',
        message: `Animação "${a.name}" em execução ao fim da janela, duração ${duration}${loading ? ' (pequena ou em região ocupada: pode ser indicador de carregamento)' : ''}; ${control(a.selector)}.`,
        evidence: {
          selector: a.selector,
          html: a.startTag,
          measurement: {
            name: 'duração total da animação',
            value: a.totalMs === null ? 'infinita' : Math.round(a.totalMs),
            ...(a.totalMs === null ? {} : { unit: 'ms' }),
          },
          threshold: `${MOVEMENT_LIMIT_MS / 1000} s`,
          reproductionStep:
            'Listar document.getAnimations() em execução e ler getComputedTiming().',
        },
      });
    }
    for (const m of o.marquees) {
      occurrences.push({
        cause: 'marquee',
        message: `Elemento marquee (texto em rolagem automática); ${control(m.selector)}.`,
        evidence: {
          selector: m.selector,
          html: m.startTag,
          reproductionStep: 'Localizar elementos <marquee> no documento principal.',
        },
      });
    }
    for (const v of o.media) {
      if (!(v.autoplay && v.loop && !v.paused)) continue;
      occurrences.push({
        cause: 'autoplay-loop-video',
        message: `Vídeo com autoplay e loop em reprodução; ${v.startTag.includes(' controls') ? 'com atributo controls' : 'sem atributo controls'}; ${control(v.selector)}.`,
        evidence: {
          selector: v.selector,
          html: v.startTag,
          reproductionStep: 'Ler autoplay, loop e paused dos elementos <video> ao fim da janela.',
        },
      });
    }
    const evidence = [o.shots.start, o.shots.end].filter((e): e is EvidenceInput => e !== null);
    if (occurrences.length === 0) {
      return {
        status: 'not-verified',
        reason: `Nenhum movimento automático observado na ${window}. Ausência de sinal não é aprovação: movimento posterior, por canvas ou em iframes não é detectado.`,
        evidence,
      };
    }
    return {
      status: 'needs-review',
      reason: `${occurrences.length} movimento(s) automático(s) observado(s) na ${window}; conferir duração e mecanismo de pausa.`,
      occurrences: occurrences.slice(0, 50),
      evidence,
    };
  },
};
