import {
  describeElementInPage,
  type AssertionCheck,
  type AssertionOutcome,
  type OccurrenceInput,
} from '@validador/core';

export const OBSERVATION_WINDOW_MS = 5_000;
const SAMPLE_INTERVAL_MS = 500;
const AUDIBLE_LIMIT_S = 3;

interface Sample {
  paused: boolean;
  currentTime: number;
  muted: boolean;
  volume: number;
}

export const autoplayAudioCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'media-autoplay-audio',
    kind: 'assertion',
    title: 'Áudio que inicia automaticamente (revisão)',
    description:
      'Observa por 5 segundos, sem interação, elementos audio e video e registra indícios de reprodução potencialmente audível e os controles encontrados, para revisão humana.',
    method: [
      `No estado loaded, sem interação, coleta a cada ${SAMPLE_INTERVAL_MS} ms durante ${OBSERVATION_WINDOW_MS / 1000} s: paused, currentTime, muted, volume e o atributo autoplay de cada <audio>/<video> do documento principal. A política de autoplay do navegador fica registrada em environment.autoplayPolicy.`,
      '',
      `- **needs-review:** há mídia no escopo, mesmo sem reprodução observada. Destaca reprodução sem mudo com volume > 0 por mais de ${AUDIBLE_LIMIT_S} s e autoplay declarado que o navegador bloqueou, junto dos controles (atributo controls).`,
      '- Os dados são indícios de reprodução potencialmente audível: não comprovam trilha sonora, som efetivo nem ausência de mecanismo de pausa.',
      '- **not-applicable:** nenhum audio ou video no documento principal (Web Audio e iframes não são avaliados). **not-verified:** falha de leitura. Nunca passed nem failed.',
    ].join('\n'),
    family: 'media',
    normative: 'wcag',
    wcag: [{ criterion: '1.4.2', level: 'A' }],
    nbr: [],
    severity: 'serious',
    confidence: 'low',
    automationLevel: 'human-review-required',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 1.4.2 Controle de áudio',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/audio-control.html',
      },
    ],
    applicability: 'Páginas com audio ou video nativos, no estado loaded.',
    version: '1.0.0',
    exceptions: [
      `Áudio de até ${AUDIBLE_LIMIT_S} segundos.`,
      'Mecanismo de pausa, parada ou volume independente atende ao critério.',
    ],
    manualReview: [
      'Se há som audível, por quanto tempo, e se existe mecanismo de pausa/parada/volume no início da página.',
      'O navegador de teste bloqueia autoplay com som sem gesto do usuário; navegadores reais podem se comportar diferente.',
      'Som por Web Audio API, em iframes ou iniciado após a janela de observação não é detectado.',
    ],
  },

  async run(ctx): Promise<AssertionOutcome> {
    const media = ctx.page.locator('audio, video');
    const total = await media.count();
    if (total === 0) {
      return {
        status: 'not-applicable',
        reason:
          'Nenhum elemento audio ou video no documento principal. Web Audio e iframes não são avaliados.',
      };
    }
    const count = Math.min(total, 20);
    const samples: Sample[][] = Array.from({ length: count }, () => []);
    const steps = OBSERVATION_WINDOW_MS / SAMPLE_INTERVAL_MS;
    for (let s = 0; s <= steps; s += 1) {
      const snap = await ctx.page.evaluate(
        (n) =>
          Array.from(document.querySelectorAll('audio, video'))
            .slice(0, n)
            .map((m) => {
              const el = m as HTMLMediaElement;
              return {
                paused: el.paused,
                currentTime: el.currentTime,
                muted: el.muted,
                volume: el.volume,
              };
            }),
        count,
      );
      snap.forEach((v, i) => samples[i]?.push(v));
      if (s < steps) await ctx.page.waitForTimeout(SAMPLE_INTERVAL_MS);
    }

    const occurrences: OccurrenceInput[] = [];
    for (let i = 0; i < count; i += 1) {
      const el = media.nth(i);
      const info = await el.evaluate(describeElementInPage);
      const attrs = await el.evaluate((m) => ({
        autoplay: m.hasAttribute('autoplay'),
        controls: m.hasAttribute('controls'),
        duration: Number.isFinite((m as HTMLMediaElement).duration)
          ? (m as HTMLMediaElement).duration
          : null,
      }));
      const series = samples[i] ?? [];
      const audible = series.filter((x) => !x.paused && !x.muted && x.volume > 0);
      const first = audible[0];
      const last = audible[audible.length - 1];
      const audibleSeconds = first && last ? last.currentTime - first.currentTime : 0;
      const evidence = {
        selector: info.selector,
        html: info.startTag,
        measurement: {
          name: 'reprodução sem mudo observada',
          value: Number(audibleSeconds.toFixed(2)),
          unit: 's',
        },
        threshold: `${AUDIBLE_LIMIT_S} s`,
        reproductionStep: `Observar paused/currentTime/muted/volume por ${OBSERVATION_WINDOW_MS / 1000} s sem interagir.`,
      };
      const controls = attrs.controls ? 'com atributo controls' : 'sem atributo controls';
      if (audibleSeconds > AUDIBLE_LIMIT_S) {
        occurrences.push({
          cause: 'media-audible-autoplay',
          message: `Mídia reproduziu sem mudo por ${audibleSeconds.toFixed(1)} s na janela de observação (${controls}). Indício, não prova de som audível.`,
          evidence,
        });
      } else if (attrs.autoplay && series.every((x) => x.paused) && !series[0]?.muted) {
        occurrences.push({
          cause: 'media-autoplay-blocked',
          message: `Autoplay com som declarado, bloqueado pela política do navegador de teste (${controls}). Em navegadores que permitem autoplay, o áudio pode iniciar sozinho.`,
          evidence,
        });
      }
    }
    return {
      status: 'needs-review',
      reason: `${total} elemento(s) de mídia observados por ${OBSERVATION_WINDOW_MS / 1000} s; ${occurrences.length} indício(s). Ausência de reprodução observada não é aprovação.`,
      occurrences,
    };
  },
};
