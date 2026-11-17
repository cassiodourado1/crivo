import { spread, type FieldData, type PageSpeedResult } from './contrato.js';

/**
 * PageSpeed Insights API v5 (Google). Só é chamada quando autorizada (opção pagespeed): envia a
 * URL da página ao Google. Funciona sem chave; a variável PAGESPEED_API_KEY é opcional e não é
 * gravada no desempenho.json. Erros, cota esgotada e ausência de dados viram not-verified com o
 * motivo; nada é estimado.
 */
export const PAGESPEED_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';

export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

interface PsiMetric {
  percentile?: number;
  category?: string;
}
interface PsiExperience {
  metrics?: Record<string, PsiMetric | undefined>;
}
interface PsiResponse {
  lighthouseResult?: {
    lighthouseVersion?: string;
    audits?: Record<string, { numericValue?: number } | undefined>;
  };
  loadingExperience?: PsiExperience;
  originLoadingExperience?: PsiExperience;
  error?: { message?: string };
}

export interface PageSpeedOptions {
  strategy: 'mobile' | 'desktop';
  runs: number;
  apiKey?: string | undefined;
  fetch?: FetchLike;
}

function requestUrl(url: string, strategy: string, apiKey?: string): string {
  const q = new URLSearchParams({ url, strategy, category: 'PERFORMANCE' });
  if (apiKey) q.set('key', apiKey);
  return `${PAGESPEED_ENDPOINT}?${q.toString()}`;
}

/** Converte a experiência de carregamento (CrUX) da resposta; null se não houver métricas. */
export function fieldFromResponse(body: PsiResponse): FieldData | null {
  const pick = (exp: PsiExperience | undefined) => {
    const m = exp?.metrics;
    if (!m) return null;
    const metric = (key: string, unit: 'ms' | 'score', scale = 1) => {
      const v = m[key];
      return v && typeof v.percentile === 'number'
        ? { p75: v.percentile / scale, unit, category: v.category ?? 'não informada' }
        : null;
    };
    const metrics = {
      lcp: metric('LARGEST_CONTENTFUL_PAINT_MS', 'ms'),
      inp: metric('INTERACTION_TO_NEXT_PAINT', 'ms'),
      // A API devolve o CLS de campo multiplicado por 100.
      cls: metric('CUMULATIVE_LAYOUT_SHIFT_SCORE', 'score', 100),
    };
    return metrics.lcp || metrics.inp || metrics.cls ? metrics : null;
  };
  const url = pick(body.loadingExperience);
  if (url) return { status: 'observed', source: 'crux-via-pagespeed', scope: 'url', metrics: url };
  const origin = pick(body.originLoadingExperience);
  if (origin)
    return { status: 'observed', source: 'crux-via-pagespeed', scope: 'origin', metrics: origin };
  return null;
}

/**
 * N chamadas ao PSI para uma estratégia: mediana de LCP, CLS e TBT de laboratório do Lighthouse
 * do Google, e os dados de campo (CrUX) da primeira resposta válida.
 */
export async function runPageSpeed(
  url: string,
  options: PageSpeedOptions,
): Promise<{ result: PageSpeedResult; field: FieldData | null; fieldReason: string | null }> {
  const doFetch: FetchLike = options.fetch ?? ((u) => fetch(u));
  const bodies: PsiResponse[] = [];
  const failures: string[] = [];
  for (let i = 0; i < options.runs; i += 1) {
    try {
      const res = await doFetch(requestUrl(url, options.strategy, options.apiKey));
      const body = (await res.json().catch(() => ({}))) as PsiResponse;
      if (!res.ok || !body.lighthouseResult) {
        failures.push(
          `execução ${i + 1}: HTTP ${res.status}${body.error?.message ? ` (${body.error.message.slice(0, 160)})` : ''}${res.status === 429 ? ' — cota excedida' : ''}`,
        );
        if (res.status === 429 || res.status === 403) break; // não insistir sem cota/permissão
        continue;
      }
      bodies.push(body);
    } catch (error) {
      failures.push(`execução ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (bodies.length === 0) {
    return {
      result: {
        status: 'not-verified',
        strategy: options.strategy,
        reason: `PageSpeed Insights indisponível: ${failures.join('; ') || 'sem resposta'}.`,
      },
      field: null,
      fieldReason: 'PageSpeed Insights indisponível; dados de campo (CrUX) não obtidos.',
    };
  }
  const audit = (key: string) =>
    bodies
      .map((b) => b.lighthouseResult?.audits?.[key]?.numericValue)
      .filter((v): v is number => typeof v === 'number');
  const s = (v: number[]) => (v.length ? spread(v) : null);
  const field = bodies.map(fieldFromResponse).find((f) => f !== null) ?? null;
  return {
    result: {
      status: 'measured',
      strategy: options.strategy,
      lighthouseVersion: bodies[0]?.lighthouseResult?.lighthouseVersion ?? 'não informada',
      runs: bodies.length,
      failedRuns: failures,
      lcpMs: s(audit('largest-contentful-paint')),
      cls: s(audit('cumulative-layout-shift')),
      tbtMs: s(audit('total-blocking-time')),
    },
    field,
    fieldReason: field
      ? null
      : 'O CrUX não tem dados de campo suficientes para esta URL nem para a origem.',
  };
}
