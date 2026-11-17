import {
  describeElementInPage,
  type AssertionCheck,
  type AssertionOutcome,
  type OccurrenceInput,
} from '@validador/core';

export const captionsCheck: AssertionCheck = {
  readOnly: true,
  meta: {
    id: 'media-captions',
    kind: 'assertion',
    title: 'Legendas em mídia pré-gravada (revisão)',
    description:
      'Inventaria elementos video e audio nativos e as faixas de legenda declaradas, para revisão humana. Legendas abertas (embutidas) não são detectáveis pelo DOM, então a regra nunca aprova.',
    method: [
      'No estado loaded, lista <video> e <audio> do documento principal e suas <track kind="captions|subtitles"> (srclang, label e se a faixa carregou).',
      '',
      '- **needs-review:** há video ou audio. Destaca video sem track de legenda e legenda que não pôde ser lida. A presença de áudio no vídeo não é determinada.',
      '- **not-applicable:** nenhum video ou audio nativo no documento principal (players em iframe não são inspecionados).',
      '- **not-verified:** falha de leitura. Nunca passed nem failed.',
    ].join('\n'),
    family: 'media',
    normative: 'wcag',
    wcag: [{ criterion: '1.2.2', level: 'A' }],
    nbr: [],
    severity: 'critical',
    confidence: 'medium',
    automationLevel: 'human-review-required',
    aggregator: false,
    references: [
      {
        title: 'WCAG 2.2 — Compreendendo o critério 1.2.2 Legendas (pré-gravadas)',
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html',
      },
    ],
    applicability: 'Páginas com video ou audio nativos, no estado loaded.',
    version: '1.0.0',
    exceptions: [
      'Mídia alternativa a texto, rotulada como tal, não precisa de legenda.',
      'Legendas abertas e soluções fora do elemento track existem e não são detectadas.',
      'Players embutidos por iframe (ex.: serviços de vídeo) ficam fora; o núcleo não se acopla a plataformas.',
    ],
    manualReview: ['Existência, sincronia e qualidade das legendas.', 'Se o vídeo tem áudio.'],
  },

  async run(ctx): Promise<AssertionOutcome> {
    const media = ctx.page.locator('video, audio');
    const total = await media.count();
    if (total === 0) {
      return {
        status: 'not-applicable',
        reason:
          'Nenhum elemento video ou audio no documento principal (iframes não inspecionados).',
      };
    }
    const occurrences: OccurrenceInput[] = [];
    const inventory: string[] = [];
    for (let i = 0; i < Math.min(total, 30); i += 1) {
      const el = media.nth(i);
      const info = await el.evaluate(describeElementInPage);
      const tracks = await el.evaluate((m) =>
        Array.from(m.querySelectorAll('track')).map((t) => ({
          kind: (t.getAttribute('kind') ?? 'subtitles').toLowerCase(),
          srclang: t.getAttribute('srclang'),
          label: t.getAttribute('label'),
          readyState: (t as HTMLTrackElement).readyState,
        })),
      );
      const captions = tracks.filter((t) => t.kind === 'captions' || t.kind === 'subtitles');
      inventory.push(`${info.tag}: ${captions.length} legenda(s)`);
      const evidence = {
        selector: info.selector,
        html: info.startTag,
        measurement: { name: 'faixas de legenda', value: captions.length },
        reproductionStep: 'Listar os elementos track do elemento de mídia.',
      };
      if (info.tag === 'video' && captions.length === 0) {
        occurrences.push({
          cause: 'media-video-without-caption-track',
          message:
            'Vídeo sem track de legenda. Verifique se há legenda aberta, alternativa ou se o vídeo não tem áudio.',
          evidence,
        });
      } else if (captions.some((t) => t.readyState === 3)) {
        occurrences.push({
          cause: 'media-caption-unreadable',
          message: 'Faixa de legenda declarada, mas não pôde ser carregada.',
          evidence,
        });
      }
    }
    return {
      status: 'needs-review',
      reason: `${total} elemento(s) de mídia (${inventory.join('; ')}). Legendas embutidas não são detectáveis pelo DOM: a verificação é humana.`,
      occurrences,
    };
  },
};
