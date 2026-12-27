import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@validador/fixture-site';
import { parseAuditRun, runAudit, type AuditRun, type UnitResult } from '@validador/core';
import {
  autoplayAudioCheck,
  axeWcagCheck,
  captionsCheck,
  headingStructureCheck,
  imageAlternativeCheck,
  landmarksCheck,
  linkAccessibleNameCheck,
  linkPurposeCheck,
  newWindowCheck,
  pageTitleCheck,
  zoomCheck,
} from '@validador/checks';

const PAGES = [
  '', // p1: home
  'm1/titulo-ausente.html',
  'm1/titulo-vazio.html',
  'm1/titulo-generico.html',
  'm1/titulo-generico-b.html',
  'm1/titulo-nome-simbolo.html',
  'm1/titulo-nome-simbolo-b.html',
  'm1/titulo-repetido-a.html',
  'm1/titulo-repetido-b.html',
  'm1/links-sem-nome.html',
  'm1/links-nome-simbolo.html',
  'm1/links-genericos.html',
  'm1/imagens-sem-alt.html',
  'm1/imagens-genericas.html',
  'm1/imagens-ok.html',
  'm1/estrutura-ruim.html',
  'm1/cabecalho-generico.html',
  'm1/landmark-nome-simbolo.html',
  'm1/cabecalho-nome-simbolo.html',
  'm1/zoom-bloqueado.html',
  'm1/midia-autoplay.html',
  'm1/video-sem-legenda.html',
  'm1/video-com-legenda.html',
  'm1/nova-janela.html',
  'm1/nova-janela-com-aviso.html',
  'm1/nova-janela-aviso-negado.html',
];

let server: FixtureServer;
let run: AuditRun;

beforeAll(async () => {
  server = await startFixtureServer();
  run = await runAudit({
    urls: PAGES.map((p) => `${server.url}${p}`),
    checks: [
      axeWcagCheck,
      pageTitleCheck,
      linkAccessibleNameCheck,
      linkPurposeCheck,
      headingStructureCheck,
      landmarksCheck,
      imageAlternativeCheck,
      zoomCheck,
      captionsCheck,
      autoplayAudioCheck,
      newWindowCheck,
    ],
    limits: { maxPages: PAGES.length },
  });
}, 240_000);

afterAll(async () => {
  await server.close();
});

const get = (checkId: string, path: string, viewportId = 'desktop'): UnitResult => {
  const page = run.sampledPages.find((p) => p.requestedUrl === `${server.url}${path}`);
  const r = run.results.find(
    (x) => x.checkId === checkId && x.pageId === page?.pageId && x.viewportId === viewportId,
  );
  if (!r) throw new Error(`sem resultado ${checkId} ${path}`);
  return r;
};
const causes = (r: UnitResult) => r.occurrences.map((o) => o.cause);
const status = (checkId: string, path: string, viewportId = 'desktop') => {
  const r = get(checkId, path, viewportId);
  return r.kind === 'assertion' ? `${r.status}/${r.completeness}` : r.status;
};

describe('regras próprias do M1 no fixture (estado loaded)', () => {
  it('execução válida pelo contrato 0.2.0', () => {
    expect(() => parseAuditRun(run)).not.toThrow();
  });

  it('content-page-title: aprovado, ausente, vazio e repetido', () => {
    expect(status('content-page-title', '')).toBe('passed/complete');
    expect(causes(get('content-page-title', 'm1/titulo-ausente.html'))).toEqual(['title-missing']);
    expect(status('content-page-title', 'm1/titulo-ausente.html')).toBe('failed/complete');
    expect(causes(get('content-page-title', 'm1/titulo-vazio.html'))).toEqual(['title-empty']);
    // Título genérico ou só de símbolo repetido acumula as duas causas:
    // a agregação não pode apagar title-generic/title-symbol-only.
    expect(status('content-page-title', 'm1/titulo-generico.html')).toBe('needs-review/partial');
    expect(causes(get('content-page-title', 'm1/titulo-generico.html'))).toEqual([
      'title-generic',
      'title-duplicate',
    ]);
    expect(causes(get('content-page-title', 'm1/titulo-generico-b.html'))).toEqual([
      'title-generic',
      'title-duplicate',
    ]);
    expect(status('content-page-title', 'm1/titulo-nome-simbolo.html')).toBe(
      'needs-review/partial',
    );
    expect(causes(get('content-page-title', 'm1/titulo-nome-simbolo.html'))).toEqual([
      'title-symbol-only',
      'title-duplicate',
    ]);
    expect(causes(get('content-page-title', 'm1/titulo-nome-simbolo-b.html'))).toEqual([
      'title-symbol-only',
      'title-duplicate',
    ]);
    expect(status('content-page-title', 'm1/titulo-repetido-a.html')).toBe('needs-review/partial');
    expect(causes(get('content-page-title', 'm1/titulo-repetido-b.html'))).toEqual([
      'title-duplicate',
    ]);
  });

  it('content-link-accessible-name: aprovado e reprovado', () => {
    expect(status('content-link-accessible-name', '')).toBe('passed/complete');
    expect(status('content-link-accessible-name', 'm1/links-sem-nome.html')).toBe(
      'failed/complete',
    );
    expect(causes(get('content-link-accessible-name', 'm1/links-sem-nome.html'))).toEqual([
      'link-empty-name',
    ]);
    expect(status('content-link-accessible-name', 'm1/links-nome-simbolo.html')).toBe(
      'needs-review/partial',
    );
    expect(causes(get('content-link-accessible-name', 'm1/links-nome-simbolo.html'))).toEqual([
      'link-symbol-only-name',
    ]);
  });

  it('content-link-purpose: sempre revisão; genéricos como ocorrência', () => {
    expect(status('content-link-purpose', '')).toBe('needs-review/complete');
    expect(get('content-link-purpose', '').occurrences).toHaveLength(0);
    // Genérico isolado e qualificado vazio ("sobre o assunto") entram;
    // descritivo ("sobre o plano de saúde") não.
    expect(causes(get('content-link-purpose', 'm1/links-genericos.html'))).toEqual([
      'link-generic-name',
      'link-generic-name',
      'link-generic-name',
    ]);
  });

  it('content-image-alternative: sem alt reprova, ambíguas em revisão, adequadas aprovam', () => {
    expect(status('content-image-alternative', 'm1/imagens-sem-alt.html')).toBe('failed/complete');
    expect(causes(get('content-image-alternative', 'm1/imagens-sem-alt.html'))).toEqual([
      'image-missing-name',
      'image-missing-name',
      'image-missing-name',
    ]);
    expect(status('content-image-alternative', 'm1/imagens-genericas.html')).toBe(
      'needs-review/partial',
    );
    expect(causes(get('content-image-alternative', 'm1/imagens-genericas.html')).sort()).toEqual([
      'image-decorative-in-context',
      'image-filename-name',
      'image-filename-name',
      'image-generic-name',
      'image-generic-name',
      'image-symbol-only-name',
    ]);
    expect(status('content-image-alternative', 'm1/imagens-ok.html')).toBe('passed/complete');
    expect(status('content-image-alternative', '')).toBe('not-applicable/complete');
  });

  it('content-heading-structure e content-landmarks: revisão com indícios', () => {
    expect(causes(get('content-heading-structure', 'm1/estrutura-ruim.html')).sort()).toEqual([
      'heading-no-level-1',
      'heading-skipped-level',
    ]);
    expect(get('content-heading-structure', '').status).toBe('needs-review');
    expect(causes(get('content-heading-structure', 'm1/cabecalho-generico.html'))).toEqual([
      'heading-generic-name',
      'heading-generic-name',
    ]);
    expect(causes(get('content-heading-structure', 'm1/cabecalho-nome-simbolo.html'))).toEqual([
      'heading-symbol-only-name',
    ]);
    expect(causes(get('content-landmarks', 'm1/estrutura-ruim.html'))).toContain(
      'landmark-no-main',
    );
    expect(causes(get('content-landmarks', 'm1/estrutura-ruim.html'))).toContain(
      'landmark-unnamed-navigation',
    );
    expect(get('content-landmarks', '').occurrences).toHaveLength(0);
    expect(causes(get('content-landmarks', 'm1/landmark-nome-simbolo.html'))).toEqual([
      'landmark-symbol-only-name',
    ]);
  });

  it('content-zoom: revisão com meta restritiva e texto cortado; registra escala obtida', () => {
    const r = get('content-zoom', 'm1/zoom-bloqueado.html', 'mobile');
    expect(r.status).toBe('needs-review');
    expect(causes(r)).toEqual(expect.arrayContaining(['zoom-meta-restricts', 'zoom-text-clipped']));
    expect(r.evidence[0]?.measurement?.name).toBe('escala mínima obtida');
    expect(get('content-zoom', 'm1/imagens-ok.html').occurrences).toHaveLength(0);
  });

  it('mídia: legendas e autoplay sempre em revisão; sem mídia, não aplicável', () => {
    expect(causes(get('media-captions', 'm1/video-sem-legenda.html'))).toEqual([
      'media-video-without-caption-track',
    ]);
    expect(get('media-captions', 'm1/video-com-legenda.html')).toMatchObject({
      status: 'needs-review',
      occurrences: [],
    });
    expect(status('media-captions', '')).toBe('not-applicable/complete');
    expect(causes(get('media-autoplay-audio', 'm1/midia-autoplay.html'))).toEqual([
      'media-autoplay-blocked',
    ]);
    expect(status('media-autoplay-audio', '')).toBe('not-applicable/complete');
  });

  it('content-new-window: observed sem aviso, not-observed com aviso', () => {
    expect(get('content-new-window', 'm1/nova-janela.html')).toMatchObject({
      kind: 'informational',
      status: 'observed',
    });
    expect(get('content-new-window', 'm1/nova-janela-com-aviso.html').status).toBe('not-observed');
    // Aviso negado não é aviso: só o link negado entra, o positivo fica fora.
    // Negação no nome não invalida aviso na descrição (terceiro link), nem a
    // negação da primeira oração invalida o aviso após "mas" sem vírgula (quarto).
    const negado = get('content-new-window', 'm1/nova-janela-aviso-negado.html');
    expect(negado.status).toBe('observed');
    expect(negado.occurrences).toHaveLength(1);
  });

  it('regras de revisão humana nunca aprovam nem reprovam', () => {
    const human = [
      'content-link-purpose',
      'content-heading-structure',
      'content-landmarks',
      'content-zoom',
      'media-captions',
      'media-autoplay-audio',
    ];
    for (const r of run.results.filter((x) => human.includes(x.checkId))) {
      expect(['needs-review', 'not-applicable', 'not-verified'], r.unitId).toContain(r.status);
    }
    expect(run.coverage.humanReview.applicableUnits).toBeGreaterThan(0);
  });

  it('agrupa axe e regra própria no mesmo elemento: imagem e link sem nome', () => {
    const groups = run.groupedFindings.map((g) => [
      g.cause,
      g.viewportId,
      g.members
        .map((m) => m.checkId)
        .sort()
        .join('+'),
    ]);
    expect(groups).toEqual(
      expect.arrayContaining([
        ['image-missing-name', 'desktop', 'axe-wcag+content-image-alternative'],
        ['link-empty-name', 'desktop', 'axe-wcag+content-link-accessible-name'],
      ]),
    );
    // Título ausente: o axe aponta o elemento html e a regra própria, title.
    // Elementos diferentes não são agrupados ("na dúvida, manter separados").
    expect(
      run.groupedFindings.some((g) => g.members.some((m) => m.checkId === 'content-page-title')),
    ).toBe(false);
  });
});
