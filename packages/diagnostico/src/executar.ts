import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import {
  DEFAULT_BROWSER_STARTUP_TIMEOUT_MS,
  resolveTargets,
  startBrowserWithDiagnosis,
  TOOL_NAME,
  TOOL_VERSION,
} from '@validador/core';
import { coletarPagina, coletarSite, type ColetaOptions, type SiteOptions } from './coleta.js';
import {
  DIAGNOSTICO_SCHEMA_VERSION,
  DiagnosticoRunSchema,
  type Modulo,
  type DiagnosticoRun,
} from './contrato.js';
import {
  avaliar,
  COOKIES_MARKETING_VERSAO,
  detectarContexto,
  tipoDePagina,
  VERIFICACOES,
} from './regras.js';

export const DIAGNOSTICO_FILE = 'diagnostico.json';
export const MAX_DIAGNOSTICO_PAGES = 5;

export interface DiagnosticoOptions extends SiteOptions {
  urls: readonly string[];
  /** Áreas opcionais. O padrão mantém o comportamento anterior e inclui todas. */
  modulos?: readonly Modulo[];
  launchBrowser?: () => Promise<Browser>;
  /** Prazo para o Chromium iniciar e responder a uma página (padrão: 60 s). */
  startupTimeoutMs?: number;
  coleta?: ColetaOptions;
  /** Progresso: chamado antes de cada página e antes das consultas do site. */
  onProgresso?: (mensagem: string) => void;
}

export const LIMITACOES = [
  'Módulo separado da acessibilidade: não altera o findings.json, a cobertura nem a avaliação WCAG. Não há nota nem estimativa de horas: prioridade e horas são decisão humana.',
  'Análise de fora, como um visitante novo no celular (390×844), sem login, sem compra, sem clicar em banners e sem enviar formulários. Requisições que não são GET/HEAD são registradas e bloqueadas; por isso, envios de analytics por POST aparecem como tentativa, não como entrega.',
  'Critérios do mercado e da legislação brasileira (CEP, Pix, parcelamento, CNPJ, LGPD) só são aplicados quando o site tem sinais de ser brasileiro (domínio .br, idioma pt, preços em R$ ou BRL).',
  `Cookies de marketing são reconhecidos por nome (lista ${COOKIES_MARKETING_VERSAO}); nomes fora da lista não são detectados. Nada aqui é parecer jurídico: itens de LGPD e do Decreto 7.962/2013 são indícios para conferir com o jurídico.`,
  'Tracking: identificadores e eventos vistos nas requisições de um carregamento. Não lê o contêiner do GTM nem o painel das plataformas; contagens duplicadas são indício a confirmar no Tag Assistant.',
  'E-mail e DNS: consultas ao domínio sem "www."; subdomínios de e-mail diferentes do site não são consultados. DNSSEC não é verificado.',
  'Respostas 429 (limite de requisições do servidor) ficam como não verificadas: não indicam erro do site.',
  'Concorrentes, dados de vendas, GA4, Search Console e serviços externos (Web Archive, Wikidata, IAs) não são consultados.',
];

export async function runDiagnostico(options: DiagnosticoOptions): Promise<DiagnosticoRun> {
  const resolved = resolveTargets(options.urls, MAX_DIAGNOSTICO_PAGES);
  const catalogoModulos = [...new Set(VERIFICACOES.map((verificacao) => verificacao.modulo))];
  const modulos = [...new Set(options.modulos ?? catalogoModulos)];
  if (modulos.length === 0 || modulos.some((modulo) => !catalogoModulos.includes(modulo))) {
    throw new Error('Selecione ao menos um módulo válido do diagnóstico ampliado.');
  }
  const modulosSelecionados = new Set(modulos);
  const started = await startBrowserWithDiagnosis(
    options.startupTimeoutMs ?? DEFAULT_BROWSER_STARTUP_TIMEOUT_MS,
    async (track) => {
      const browser = await (
        options.launchBrowser ?? (() => chromium.launch({ headless: true }))
      )();
      track(browser);
      const browserVersion = browser.version();
      const context = await browser.newContext();
      try {
        await context.newPage();
      } finally {
        await context.close();
      }
      return { browser, browserVersion };
    },
  );
  const { browser, browserVersion } = started;
  try {
    const paginas = [];
    let n = 0;
    for (const t of resolved.pages) {
      n += 1;
      options.onProgresso?.(`página ${n} de ${resolved.pages.length}: ${t.url}`);
      paginas.push(await coletarPagina(browser, `p${n}`, t.url, options.coleta));
    }
    const canonicals = modulosSelecionados.has('seo')
      ? paginas.flatMap((p) => {
          if (!p.dom?.canonical) return [];
          try {
            return [new URL(p.dom.canonical, p.finalUrl ?? p.url).href];
          } catch {
            return [];
          }
        })
      : [];
    options.onProgresso?.(`consultas dos módulos: ${modulos.join(', ')}`);
    const site = await coletarSite(browser, resolved.origin, canonicals, { ...options, modulos });
    const contexto = detectarContexto(paginas, resolved.origin);
    const resultados = avaliar({ site, paginas }, contexto).filter((resultado) =>
      modulosSelecionados.has(resultado.modulo),
    );
    const run: DiagnosticoRun = {
      schemaVersion: DIAGNOSTICO_SCHEMA_VERSION,
      runId: randomUUID(),
      createdAt: new Date().toISOString(),
      tool: { name: TOOL_NAME, version: TOOL_VERSION, browser: `chromium ${browserVersion}` },
      target: { origin: resolved.origin },
      contexto,
      paginas: paginas.map((p) => ({
        pageId: p.pageId,
        url: p.url,
        finalUrl: p.finalUrl,
        status: p.status,
        motivo: p.motivo,
        tipo: tipoDePagina(p),
      })),
      verificacoes: VERIFICACOES.filter((verificacao) =>
        modulosSelecionados.has(verificacao.modulo),
      ),
      resultados,
      limitacoes: LIMITACOES,
    };
    return DiagnosticoRunSchema.parse(run);
  } finally {
    await browser.close();
  }
}

export async function writeDiagnostico(run: DiagnosticoRun, dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const file = join(dir, DIAGNOSTICO_FILE);
  await writeFile(file, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
  return file;
}
