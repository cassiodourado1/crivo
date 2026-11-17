import type { CheckContext, InformationalOutcome, OccurrenceInput } from '@validador/core';

/**
 * Lista versionada de assinaturas (catálogo M3, G5). São dados: domínio de script e, quando
 * documentado pelo fornecedor, seletor do elemento raiz do widget. A lista não é exaustiva;
 * presença de assinatura não comprova acessibilidade e ausência não comprova ausência do recurso.
 */
export const SIGNATURES_VERSION = '1.0.0';

export interface Signature {
  vendor: string;
  /** Domínios de script (o host ou subdomínios dele). */
  hosts: readonly string[];
  /** Seletores de elementos do widget no DOM, quando documentados. */
  selectors: readonly string[];
}

export const OVERLAY_SIGNATURES: readonly Signature[] = [
  { vendor: 'accessiBe', hosts: ['acsbapp.com', 'acsbap.com'], selectors: [] },
  { vendor: 'UserWay', hosts: ['userway.org'], selectors: [] },
  { vendor: 'AudioEye', hosts: ['audioeye.com'], selectors: [] },
  { vendor: 'EqualWeb', hosts: ['equalweb.com'], selectors: [] },
  { vendor: 'Recite Me', hosts: ['reciteme.com'], selectors: [] },
];

export const LIBRAS_SIGNATURES: readonly Signature[] = [
  {
    vendor: 'VLibras',
    hosts: ['vlibras.gov.br'],
    // Marcação de integração publicada pelo VLibras: <div vw> com vw-access-button e vw-plugin-wrapper.
    selectors: ['[vw]', '[vw-access-button]', '[vw-plugin-wrapper]'],
  },
  { vendor: 'Hand Talk', hosts: ['handtalk.me'], selectors: [] },
];

export function renderSignatures(list: readonly Signature[]): string {
  return list
    .map(
      (s) =>
        `${s.vendor} (scripts de ${s.hosts.join(', ')}${s.selectors.length ? `; elementos ${s.selectors.join(', ')}` : ''})`,
    )
    .join('; ');
}

export function hostMatches(url: string, hosts: readonly string[]): string | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  return hosts.find((h) => host === h || host.endsWith(`.${h}`)) ?? null;
}

interface PageSignals {
  scripts: { src: string; startTag: string; selector: string }[];
  resources: string[];
  bodyText: number;
  iframes: number;
  hits: { selector: string; matched: string; startTag: string }[];
}

/** Função serializável: lê atributos e o registro de recursos, sem executar nada. */
function collectSignals(selectors: string[]): PageSignals {
  const startTag = (el: Element) =>
    `<${el.localName}${Array.from(el.attributes, (a) => ` ${a.name}="${a.value}"`).join('')}>`;
  const scripts = Array.from(document.querySelectorAll('script[src]'))
    .slice(0, 500)
    .map((s, i) => ({
      src: (s as HTMLScriptElement).src,
      startTag: startTag(s),
      selector: `script[src]:nth-of-type(${i + 1})`,
    }));
  const resources = performance
    .getEntriesByType('resource')
    .filter((e) => (e as PerformanceResourceTiming).initiatorType === 'script')
    .map((e) => e.name)
    .slice(0, 500);
  const hits: PageSignals['hits'] = [];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) hits.push({ selector: sel, matched: sel, startTag: startTag(el) });
  }
  return {
    scripts,
    resources,
    bodyText: (document.body?.innerText ?? '').trim().length,
    iframes: document.querySelectorAll('iframe').length,
    hits,
  };
}

/** Execução comum das informativas brasileiras: só registra sinais observados. */
export async function observeSignatures(
  ctx: CheckContext,
  list: readonly Signature[],
  what: string,
): Promise<InformationalOutcome> {
  const signals = await ctx.page.evaluate(
    collectSignals,
    list.flatMap((s) => [...s.selectors]),
  );
  if (signals.bodyText === 0 && signals.iframes > 0) {
    return {
      status: 'not-verified',
      reason: `O documento principal não tem texto e contém ${signals.iframes} iframe(s); o conteúdo dos iframes não é inspecionado.`,
    };
  }
  const occurrences: OccurrenceInput[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    for (const script of signals.scripts) {
      const host = hostMatches(script.src, s.hosts);
      if (!host || seen.has(`${s.vendor}|${script.src}`)) continue;
      seen.add(`${s.vendor}|${script.src}`);
      occurrences.push({
        cause: `signature-script:${s.vendor}`,
        message: `Script de ${s.vendor} referenciado (${host}). Sinal observado: não comprova ${what} funcional nem acessibilidade.`,
        evidence: {
          selector: script.selector,
          html: script.startTag,
          measurement: { name: 'src', value: script.src.slice(0, 200) },
          reproductionStep: 'Ler o atributo src dos elementos <script> do documento principal.',
        },
      });
    }
    for (const url of signals.resources) {
      const host = hostMatches(url, s.hosts);
      if (!host || [...seen].some((k) => k.startsWith(`${s.vendor}|`))) continue;
      seen.add(`${s.vendor}|${url}`);
      occurrences.push({
        cause: `signature-resource:${s.vendor}`,
        message: `Recurso de script de ${s.vendor} carregado (${host}). Sinal observado: não comprova ${what} funcional nem acessibilidade.`,
        evidence: {
          measurement: { name: 'recurso', value: url.slice(0, 200) },
          reproductionStep:
            'Ler performance.getEntriesByType("resource") com initiatorType "script".',
        },
      });
    }
    for (const hit of signals.hits.filter((h) => s.selectors.includes(h.selector))) {
      occurrences.push({
        cause: `signature-element:${s.vendor}`,
        message: `Elemento do widget de ${s.vendor} presente (${hit.selector}). Sinal observado: não comprova ${what} funcional nem acessibilidade.`,
        evidence: {
          selector: hit.selector,
          html: hit.startTag,
          reproductionStep: `Procurar ${hit.selector} no documento principal.`,
        },
      });
    }
  }
  if (occurrences.length > 0) {
    const vendors = [
      ...new Set(occurrences.map((o) => o.cause.slice(o.cause.indexOf(':') + 1))),
    ].join(', ');
    return {
      status: 'observed',
      reason: `Sinal de ${what} observado: ${vendors}. Informação descritiva: presença não comprova acessibilidade.`,
      occurrences,
    };
  }
  return {
    status: 'not-observed',
    reason: `Nenhuma assinatura da lista ${SIGNATURES_VERSION} no documento principal. Ausência de sinal não comprova ausência de ${what}: a lista não é exaustiva e iframes não são inspecionados.`,
  };
}
