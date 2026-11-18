import type { DesempenhoRun } from '@validador/desempenho';

/**
 * Seção de desempenho do relatório (M5 no M4): independente da acessibilidade. Não altera
 * cobertura, barreiras nem plano; Core Web Vitals não são requisitos WCAG. Só texto e números
 * já validados pelo contrato do desempenho.json.
 */
export interface DesempenhoView {
  aviso: string;
  medidoEm: string;
  paginas: {
    url: string;
    perfis: {
      perfil: string;
      condicoes: string;
      lcp: string;
      cls: string;
      fcp: string;
      ttfb: string;
      medicoes: string;
    }[];
    inp: string;
    pagespeed: string[];
    campo: string;
  }[];
  observacoes: string[];
  limitacoes: string[];
}

const nf = (digits: number) =>
  new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

function fmt(
  s: { min: number; max: number; median: number } | null,
  unit: string,
  digits = 0,
): string {
  if (!s) return 'não medido';
  const f = nf(digits);
  return s.min === s.max
    ? `${f.format(s.median)}${unit}`
    : `${f.format(s.median)}${unit} (de ${f.format(s.min)} a ${f.format(s.max)})`;
}

export function buildDesempenhoView(run: DesempenhoRun): DesempenhoView {
  return {
    aviso:
      'Módulo separado da acessibilidade: estes números não alteram a cobertura, as barreiras nem o plano. Core Web Vitals não são requisitos da WCAG.',
    medidoEm: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(run.createdAt),
    ),
    paginas: run.pages.map((p) => ({
      url: p.url,
      perfis: p.lab.map((vp) => ({
        perfil: vp.viewportId === 'mobile' ? 'Celular' : 'Desktop',
        condicoes: vp.conditions,
        lcp: fmt(vp.summary?.lcpMs ?? null, ' ms'),
        cls: fmt(vp.summary?.cls ?? null, '', 3),
        fcp: fmt(vp.summary?.fcpMs ?? null, ' ms'),
        ttfb: fmt(vp.summary?.ttfbMs ?? null, ' ms'),
        medicoes: vp.summary
          ? `${vp.summary.measuredRuns} de ${vp.runs.length} (mediana)`
          : `0 de ${vp.runs.length}: não verificado`,
      })),
      inp: p.lab[0]?.inp.reason ?? 'INP não medido em laboratório.',
      pagespeed: p.pagespeed.map((r) =>
        r.status === 'measured'
          ? `PageSpeed (${r.strategy}, Lighthouse ${r.lighthouseVersion}): LCP ${fmt(r.lcpMs, ' ms')}, CLS ${fmt(r.cls, '', 3)}, TBT ${fmt(r.tbtMs, ' ms')}.`
          : r.status === 'not-requested'
            ? 'PageSpeed Insights não solicitado (a URL não foi enviada ao Google).'
            : `PageSpeed Insights não verificado: ${r.reason}`,
      ),
      campo:
        p.field.status === 'observed'
          ? `Dados de campo do CrUX (${p.field.scope === 'url' ? 'desta URL' : 'da origem inteira'}, p75): LCP ${p.field.metrics.lcp ? `${nf(0).format(p.field.metrics.lcp.p75)} ms` : 'sem dado'}, INP ${p.field.metrics.inp ? `${nf(0).format(p.field.metrics.inp.p75)} ms` : 'sem dado'}, CLS ${p.field.metrics.cls ? nf(2).format(p.field.metrics.cls.p75) : 'sem dado'}.`
          : p.field.status === 'not-requested'
            ? 'Dados de campo (CrUX) não solicitados.'
            : `Dados de campo não verificados: ${p.field.reason}`,
    })),
    observacoes: run.observations.map((o) => o.text),
    limitacoes: run.limitations,
  };
}
