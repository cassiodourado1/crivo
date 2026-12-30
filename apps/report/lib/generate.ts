import { buildApresentacaoHtml } from './apresentacao.ts';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium, type Browser, type Page } from 'playwright';
import { criarPastaDeSaida, parseFindingsJson } from '@validador/core';
import { parseDesempenho } from '@validador/desempenho';
import { buildDesempenhoView } from './desempenho-view.ts';
import { parseDiagnostico } from '@validador/diagnostico';
import { buildDiagnosticoView } from './diagnostico-view.ts';
import { pngSize } from './safe.ts';
import { prepararPacote } from './prompt-correcao.ts';
import { textoApresentado } from './comparacao/html.ts';
import { postprocessHtml, securityProblems } from './postprocess.ts';
import { serveDirectory } from './static-server.ts';
import { withLock } from './trava.ts';
import {
  buildReportView,
  resolveBranding,
  resumoDoRelatorio,
  type ReportView,
  type ViewIssue,
} from './view-model.ts';

const run = promisify(execFile);

/** Tetos por etapa da finalização; o orçamento total (prazoMs) sempre limita. */
export const PRAZO_PADRAO_RELATORIO_MS = 10 * 60_000;
const LAUNCH_TIMEOUT_MS = 60_000;
const TRAVA_ESPERA_MAX_MS = 5 * 60_000;
const NUXT_TIMEOUT_MS = 5 * 60_000;
const PDF_TIMEOUT_MS = 2 * 60_000;
const FECHO_GRACA_MS = 5_000;

/** Erro de prazo da finalização, com a etapa nomeada. */
export class PrazoRelatorioError extends Error {
  constructor(etapa: string, ms: number) {
    super(`Tempo esgotado na finalização do relatório (${etapa}, ${ms} ms sem concluir).`);
    this.name = 'PrazoRelatorioError';
  }
}

/** Espera no máximo `ms` pela etapa; o resultado tardio é descartado. */
export async function etapaComPrazo<T>(
  etapa: string,
  ms: number,
  trabalho: Promise<T> | (() => Promise<T>),
): Promise<T> {
  const promessa = typeof trabalho === 'function' ? trabalho() : trabalho;
  promessa.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promessa,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new PrazoRelatorioError(etapa, ms)), Math.max(0, ms));
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Fecha com graça limitada e nunca lança: fechamento pendurado não segura o terminal. */
export async function fecharComGraca(
  fechar: () => Promise<unknown>,
  gracaMs: number = FECHO_GRACA_MS,
): Promise<boolean> {
  try {
    await etapaComPrazo('fechamento', gracaMs, fechar);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lança o navegador da finalização com prazo; navegador que só aparece depois
 * do prazo é fechado com graça e nunca é usado.
 */
export async function lancarComPrazo(lancar: () => Promise<Browser>, ms: number): Promise<Browser> {
  const abertura = lancar();
  try {
    return await etapaComPrazo('abertura do navegador', ms, abertura);
  } catch (error) {
    abertura.then((tardio) => fecharComGraca(() => tardio.close())).catch(() => undefined);
    throw error;
  }
}

/** Subprocesso com prazo e kill: vencido, o filho é morto e a etapa falha. */
export async function executarComPrazo(
  arquivo: string,
  args: string[],
  opcoes: { cwd: string; env: NodeJS.ProcessEnv; maxBuffer: number },
  ms: number,
): Promise<void> {
  await run(arquivo, args, { ...opcoes, timeout: Math.max(1, ms), killSignal: 'SIGKILL' });
}

/** String CSS segura para texto de marca (só aspas e barras escapadas; sem quebras). */
export function cssString(value: string): string {
  return `"${value
    .replace(/[\\"]/g, '\\$&')
    .replace(/[\r\n\f]/g, ' ')
    .replace(/[<>]/g, '')}"`;
}
export const APP_DIR = fileURLToPath(new URL('..', import.meta.url));

export interface GenerateOptions {
  findingsPath: string;
  outDir: string;
  /** JSON local de marca: { nome, subtitulo, corPrimaria }. */
  brandingPath?: string;
  /** PDF executivo (padrão: sim). */
  pdf?: boolean;
  /** PDF técnico completo, com o anexo por elemento (padrão: não). */
  pdfTecnico?: boolean;
  /** Identifica que módulos opcionais ainda podem estar em execução. */
  parcial?: boolean;
  /** desempenho.json (M5) da mesma origem: seção independente no HTML e nos PDFs. */
  desempenhoPath?: string;
  /** diagnostico.json (M8) da mesma origem: seção independente no HTML e nos PDFs. */
  diagnosticoPath?: string;
  /**
   * Orçamento total da geração (launch, recortes, trava, Nuxt, PDFs e
   * fechamentos). O servidor passa o restante do prazo da auditoria, já sem a
   * reserva para persistir o terminal; vencido, a geração falha explícita em
   * vez de pendurar até o kill externo (caso 03). Padrão: 10 min.
   */
  prazoMs?: number;
}

export interface GenerateResult {
  html: string;
  pdf: string | null;
  pdfTecnico: string | null;
  /** Apresentação em slides para o cliente (PDF), gerada junto com o PDF executivo. */
  apresentacao: string | null;
  view: ReportView;
  warnings: string[];
  capturesCopied: number;
}

/**
 * Gera o relatório local: valida o findings.json, monta o modelo de visualização, renderiza
 * com o Nuxt (geração estática), remove o JavaScript do framework, aplica a CSP, copia só as
 * capturas referenciadas e, opcionalmente, imprime o PDF com marcação (tagged) e sumário.
 * Execuções concorrentes no mesmo checkout são serializadas pela trava de lib/trava.ts (pastas
 * .gerado e .output do app).
 */
export async function generateReport(options: GenerateOptions): Promise<GenerateResult> {
  const prazoTotalMs = options.prazoMs ?? PRAZO_PADRAO_RELATORIO_MS;
  const inicioGeracao = Date.now();
  const restanteMs = () => prazoTotalMs - (Date.now() - inicioGeracao);
  /** Prazo da etapa: teto próprio, fração do restante e o orçamento total. */
  const prazoEtapa = (etapa: string, tetoMs: number, fracaoDoRestante = 1): number => {
    const restante = restanteMs();
    if (restante <= 0) throw new PrazoRelatorioError(etapa, prazoTotalMs);
    return Math.max(1, Math.min(tetoMs, Math.floor(restante * fracaoDoRestante)));
  };
  const findingsPath = resolve(options.findingsPath);
  const outDir = resolve(options.outDir);
  const sourceDir = dirname(findingsPath);
  const runData = parseFindingsJson(await readFile(findingsPath, 'utf8'));
  const warnings: string[] = [];
  let brandingInput: unknown = {};
  if (options.brandingPath) {
    try {
      brandingInput = JSON.parse(await readFile(resolve(options.brandingPath), 'utf8'));
    } catch (error) {
      warnings.push(`marca não lida (${String(error)}); usado o padrão.`);
    }
  }
  const { branding, warnings: bw } = resolveBranding(brandingInput);
  warnings.push(...bw);

  // Capturas: só as referenciadas, com caminho validado e PNG legível.
  const sizes = new Map<string, { width: number; height: number } | null>();
  const sizeOf = (rel: string) => sizes.get(rel) ?? null;
  for (const r of runData.results) {
    for (const o of r.occurrences) {
      const p = o.evidence.screenshot?.path;
      if (!p || sizes.has(p)) continue;
      try {
        sizes.set(p, pngSize(await readFile(join(sourceDir, p))));
      } catch {
        sizes.set(p, null);
      }
    }
  }
  // Motivos publicados passam pelo mesmo saneador das comparações (URLs, dados pessoais e segredos).
  const view = buildReportView(runData, {
    branding,
    imageSize: sizeOf,
    redigirMotivo: textoApresentado,
  });
  if (options.desempenhoPath) {
    const perf = parseDesempenho(
      JSON.parse(await readFile(resolve(options.desempenhoPath), 'utf8')),
    );
    if (perf.target.origin !== runData.target.origin) {
      warnings.push(
        `desempenho.json de outra origem (${perf.target.origin}); seção de desempenho omitida.`,
      );
    } else {
      view.desempenho = buildDesempenhoView(perf);
    }
  }
  if (options.diagnosticoPath) {
    const diag = parseDiagnostico(
      JSON.parse(await readFile(resolve(options.diagnosticoPath), 'utf8')),
    );
    if (diag.target.origin !== runData.target.origin) {
      warnings.push(
        `diagnostico.json de outra origem (${diag.target.origin}); seção de diagnóstico omitida.`,
      );
    } else {
      view.diagnostico = buildDiagnosticoView(diag);
    }
  }
  await criarPastaDeSaida(join(outDir, 'capturas'));
  let pdf: string | null = null;
  let pdfTecnico: string | null = null;
  let apresentacao: string | null = null;
  let capturesCopied = 0;
  const launchMs = prazoEtapa('abertura do navegador', LAUNCH_TIMEOUT_MS);
  const browser = await lancarComPrazo(() => chromium.launch({ timeout: launchMs }), launchMs);
  try {
    warnings.push(
      ...(await cropEvidence(view.issues, sourceDir, outDir, browser, {
        budgetMs: Math.min(CROP_BUDGET_MS, Math.max(1, Math.floor(restanteMs() * 0.25))),
      })),
    );

    // .gerado e .output são pastas compartilhadas do app Nuxt: a geração é serializada entre
    // processos (CLI, servidor, testes em paralelo) para um relatório nunca receber os dados de
    // outro.
    // Espera pela trava limitada a metade do restante: sobra orçamento para
    // gerar (Nuxt) e imprimir (PDF) ou falhar explícito dentro do prazo.
    const esperaTravaMs = prazoEtapa('espera pela trava de geração', TRAVA_ESPERA_MAX_MS, 0.5);
    const built = await withLock(
      join(APP_DIR, '.gerando'),
      async () => {
        const gen = join(APP_DIR, '.gerado');
        await etapaComPrazo(
          'preparação da geração',
          prazoEtapa('preparação da geração', 60_000),
          () => rm(gen, { recursive: true, force: true }),
        );
        await mkdir(gen, { recursive: true });
        await writeFile(join(gen, 'relatorio.json'), JSON.stringify(view));
        // Textos do prompt de correção (Etapa 1), usados só pelo diálogo opcional do relatório.
        await writeFile(join(gen, 'correcao.json'), JSON.stringify(prepararPacote(runData)));
        await etapaComPrazo(
          'preparação da geração',
          prazoEtapa('preparação da geração', 60_000),
          () => rm(join(APP_DIR, '.output'), { recursive: true, force: true }),
        );
        // Nuxt com timeout e kill, deixando fração do restante para os PDFs.
        await executarComPrazo(
          process.execPath,
          [join(APP_DIR, 'node_modules/nuxt/bin/nuxt.mjs'), 'generate'],
          {
            cwd: APP_DIR,
            env: { ...process.env, NUXT_TELEMETRY_DISABLED: '1' },
            maxBuffer: 32 * 1024 * 1024,
          },
          prazoEtapa('geração do HTML (Nuxt)', NUXT_TIMEOUT_MS, 0.7),
        );
        return readFile(join(APP_DIR, '.output/public/index.html'), 'utf8');
      },
      { maxWaitMs: esperaTravaMs },
    );
    let html = postprocessHtml(built);
    if (options.parcial) {
      const aviso =
        '<aside id="aviso-parcial" role="status"><strong>Resultado parcial</strong><p>Acessibilidade pronta. Os módulos opcionais selecionados ainda estão sendo analisados; atualize esta página de auditoria para abrir o relatório completo quando terminar.</p></aside>';
      if (!/<body[^>]*>/i.test(html))
        throw new Error('HTML gerado sem <body>: geração do Nuxt inesperada.');
      html = html.replace(/<body([^>]*)>/i, `<body$1>${aviso}`);
    }
    const problems = securityProblems(html);
    if (problems.length > 0) throw new Error(`HTML do relatório recusado: ${problems.join('; ')}`);

    await writeFile(join(outDir, 'index.html'), html);
    // Resumo para a página de detalhe do servidor (Lote 2): contagens e três títulos principais.
    await writeFile(join(outDir, 'resumo.json'), JSON.stringify(resumoDoRelatorio(view)));
    const css = await readFile(join(APP_DIR, 'estatico/relatorio.css'), 'utf8');
    await writeFile(
      join(outDir, 'relatorio.css'),
      options.parcial
        ? `${css}\n#aviso-parcial{margin:1rem auto;padding:1rem;max-width:72rem;border:2px solid #9a6700;border-radius:.5rem;background:#fff8c5;color:#24292f}#aviso-parcial p{margin:.4rem 0 0}\n`
        : css,
    );
    await copyFile(join(APP_DIR, 'estatico/filtros.js'), join(outDir, 'filtros.js'));
    await writeFile(
      join(outDir, 'marca.css'),
      // Cores da marca (validadas contra o fundo escuro): tela e capa do PDF. As páginas internas
      // do PDF são claras e usam acentos próprios com contraste sobre branco.
      `@media screen{:root{--cor-primaria:${branding.corPrimaria};--cor-destaque:${branding.corDestaque}}}\n@media print{.capa{--cor-primaria:${branding.corPrimaria};--cor-destaque:${branding.corDestaque}}}\n@page{@bottom-left{content:${cssString(`${branding.nome} · ${branding.subtitulo}`)}}}\n`,
    );
    const capturasCopiadas = new Set<string>();
    for (const issue of view.issues) {
      if (!issue.screenshot) continue;
      const target = join(outDir, issue.screenshot.src);
      if (capturasCopiadas.has(target)) continue;
      capturasCopiadas.add(target);
      const source = join(sourceDir, issue.screenshot.src);
      // Regenerar na mesma pasta precisa trocar a captura pela da execução atual;
      // só dispensa a cópia quando origem e destino são o mesmo arquivo.
      if (resolve(source) === resolve(target)) continue;
      const [origemStat, destinoStat] = await Promise.all([
        stat(source).catch(() => null),
        stat(target).catch(() => null),
      ]);
      if (
        origemStat &&
        destinoStat &&
        origemStat.dev === destinoStat.dev &&
        origemStat.ino === destinoStat.ino
      )
        continue;
      await criarPastaDeSaida(dirname(target));
      await copyFile(source, target);
      capturesCopied += 1;
    }

    await writeFile(join(outDir, APRESENTACAO_HTML), buildApresentacaoHtml(view));

    if (options.pdf !== false || options.pdfTecnico) {
      const server = await etapaComPrazo(
        'servidor local dos PDFs',
        prazoEtapa('servidor local dos PDFs', 30_000),
        () => serveDirectory(outDir),
      );
      try {
        if (options.pdf !== false) {
          pdf = join(outDir, PDF_EXECUTIVO);
          await printPdf(
            browser,
            server.url,
            'executivo',
            pdf,
            prazoEtapa('PDF executivo', PDF_TIMEOUT_MS, 0.5),
          );
          apresentacao = join(outDir, APRESENTACAO_PDF);
          await printSlides(
            browser,
            `${server.url}${APRESENTACAO_HTML}`,
            apresentacao,
            prazoEtapa('PDF da apresentação', PDF_TIMEOUT_MS, 0.5),
          );
        }
        if (options.pdfTecnico) {
          pdfTecnico = join(outDir, PDF_TECNICO);
          await printPdf(
            browser,
            server.url,
            'tecnico',
            pdfTecnico,
            prazoEtapa('PDF técnico', PDF_TIMEOUT_MS),
          );
        }
      } finally {
        await fecharComGraca(() => server.close());
      }
    }
  } finally {
    await fecharComGraca(() => browser.close());
  }
  return {
    html: join(outDir, 'index.html'),
    pdf,
    pdfTecnico,
    apresentacao,
    view,
    warnings,
    capturesCopied,
  };
}

export const PDF_EXECUTIVO = 'relatorio-executivo.pdf';
export const PDF_TECNICO = 'relatorio-tecnico.pdf';
export const APRESENTACAO_HTML = 'apresentacao.html';
export const APRESENTACAO_PDF = 'apresentacao.pdf';

/** Slides 1280×720 (tamanho do @page da apresentação), com fundo. */
export async function printSlides(
  browser: Browser,
  url: string,
  path: string,
  prazoMs: number = PDF_TIMEOUT_MS,
): Promise<void> {
  const inicio = Date.now();
  const restante = () => Math.max(1, prazoMs - (Date.now() - inicio));
  const page = await etapaComPrazo('abertura da página do PDF', restante(), () =>
    browser.newPage(),
  );
  try {
    await etapaComPrazo('carga da página do PDF', restante(), () =>
      page.goto(url, { waitUntil: 'load', timeout: restante() }),
    );
    await etapaComPrazo('preparação do PDF', restante(), () =>
      page.emulateMedia({ media: 'print' }),
    );
    await etapaComPrazo('impressão do PDF', restante(), () =>
      page.pdf({ path, preferCSSPageSize: true, printBackground: true, tagged: true }),
    );
  } finally {
    await fecharComGraca(() => page.close());
  }
}

/**
 * Imprime o relatório. Executivo: capa, barreiras, evidências, plano e limites essenciais (o
 * anexo por elemento é omitido e o texto .anexo diz onde ele está). Técnico: tudo, com os
 * detalhes abertos. Tamanho e margens vêm do @page do CSS (A4 paisagem).
 */
export async function printPdf(
  browser: Browser,
  url: string,
  mode: 'executivo' | 'tecnico',
  path: string,
  prazoMs: number = PDF_TIMEOUT_MS,
): Promise<void> {
  const inicio = Date.now();
  const restante = () => Math.max(1, prazoMs - (Date.now() - inicio));
  const page = await etapaComPrazo('abertura da página do PDF', restante(), () =>
    browser.newPage(),
  );
  try {
    await etapaComPrazo('carga da página do PDF', restante(), () =>
      page.goto(url, { waitUntil: 'load', timeout: restante() }),
    );
    await etapaComPrazo('preparação do PDF', restante(), () =>
      page.evaluate((m) => {
        document.documentElement.dataset.pdf = m;
        if (m === 'tecnico') {
          for (const d of Array.from(document.querySelectorAll('details'))) d.open = true;
        }
        document.title = `${document.title} (${m === 'tecnico' ? 'anexo técnico' : 'resumo executivo'})`;
      }, mode),
    );
    await etapaComPrazo('preparação do PDF', restante(), () =>
      page.emulateMedia({ media: 'print' }),
    );
    await etapaComPrazo('impressão do PDF', restante(), () =>
      page.pdf({
        path,
        preferCSSPageSize: true,
        printBackground: true,
        tagged: true,
        outline: true,
      }),
    );
  } finally {
    await fecharComGraca(() => page.close());
  }
}

/** Tamanho mínimo do recorte (proporção 16:9) e margem em torno do elemento destacado. */
const CROP_MIN = { width: 720, height: 405 };
const CROP_PADDING = 96;
/** Tempo máximo de cada etapa de um recorte (o padrão do Playwright, sem aumentar). */
const CROP_TIMEOUT_MS = 30_000;
/**
 * Orçamento total dos recortes. Na issue #101 o Chromium headless travou a produção de
 * frames por dezenas de segundos até numa página branca, sem relação com o conteúdo do
 * recorte; sem teto, cada recorte somaria um timeout ao relatório. Estourado o orçamento,
 * os recortes restantes são pulados e a captura original continua sendo exibida.
 */
const CROP_BUDGET_MS = 60_000;
/** Espera máxima pela limpeza (fechar página, remover parcial, fechar servidor). */
const CROP_CLEANUP_MS = 5_000;

export type CropIssue = Pick<ViewIssue, 'id' | 'screenshot'>;

export interface CropEvidenceOptions {
  timeoutMs?: number;
  budgetMs?: number;
  /** Relógio injetável para teste determinístico do orçamento. */
  now?: () => number;
  /** Servidor das capturas injetável para teste de falha de abertura/fechamento. */
  serveDirectory?: (dir: string) => Promise<{ url: string; close(): Promise<void> }>;
  /** Escrita do recorte injetável para teste de orçamento esgotando na gravação. */
  writeFile?: (path: string, data: Buffer) => Promise<void>;
}

/** Erro de orçamento: nenhuma etapa nova começa depois do prazo. */
class CropBudgetError extends Error {
  constructor() {
    super('orçamento de tempo dos recortes esgotado');
    this.name = 'CropBudgetError';
  }
}

function cropTimeoutError(stage: string, ms: number): Error {
  const error = new Error(`${stage}: tempo esgotado após ${ms}ms`);
  error.name = 'TimeoutError';
  return error;
}

/** Espera no máximo `ms` por uma etapa; a promessa tardia é descartada por quem chama. */
async function comPrazo<T>(promise: Promise<T>, ms: number, stage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(cropTimeoutError(stage, ms)), ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Categoria controlada do erro para o aviso: nunca a mensagem bruta, que pode
 * conter caminho absoluto ou outro dado da máquina de quem gera o relatório.
 */
function categoriaErro(error: unknown): string {
  if (error instanceof CropBudgetError) return 'orçamento de tempo esgotado';
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError') return 'timeout';
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && ['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EROFS'].includes(code))
    return 'falha de acesso a arquivo';
  return 'erro inesperado';
}

/**
 * Recorte legível em torno do elemento destacado, com o contorno desenhado na imagem. A captura
 * original é preservada e continua acessível por link. Sem destaque, não há recorte (a captura
 * inteira é exibida com altura limitada, sem cortes enganosos). Recorte é melhoria de leitura,
 * nunca requisito do relatório: falha num recorte (timeout de screenshot inclusive) vira aviso
 * com ID e etapa, mantém a captura original e não impede os próximos recortes nem a geração.
 * `screenshot.crop` só é preenchido depois que o arquivo do recorte foi gravado. Todas as
 * esperas (abrir página, viewport, conteúdo, screenshot, limpeza e servidor) têm prazo:
 * nenhuma etapa começa depois do orçamento e nenhuma limpeza espera sem limite.
 */
export async function cropEvidence(
  issues: CropIssue[],
  sourceDir: string,
  outDir: string,
  browser: Browser,
  options: CropEvidenceOptions = {},
): Promise<string[]> {
  const warnings: string[] = [];
  // Destaque útil: nem minúsculo (linha) nem quase a tela inteira; senão, sem recorte.
  const shots = issues.filter((i) => {
    const s = i.screenshot;
    const h = s?.highlight;
    if (!s || !h) return false;
    return h.width >= 8 && h.height >= 8 && h.width * h.height <= 0.5 * s.width * s.height;
  });
  if (shots.length === 0) return warnings;
  const timeoutMs = options.timeoutMs ?? CROP_TIMEOUT_MS;
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? CROP_BUDGET_MS);
  const restante = () => deadline - now();
  /** Prazo da próxima etapa; zero ou menos significa não começar. */
  const prazoEtapa = () => {
    const ms = Math.min(timeoutMs, restante());
    if (ms <= 0) throw new CropBudgetError();
    return ms;
  };
  /** Prazo da limpeza: limitado mesmo com o orçamento já estourado. */
  const prazoLimpeza = () => Math.max(250, Math.min(CROP_CLEANUP_MS, restante()));
  const fecharPagina = async (page: Page | null) => {
    if (!page) return;
    await comPrazo(page.close(), prazoLimpeza(), 'fechar página').catch(() => undefined);
  };

  let server: { url: string; close(): Promise<void> };
  try {
    const serverTimeout = prazoEtapa();
    const openingServer = (options.serveDirectory ?? serveDirectory)(sourceDir);
    try {
      server = await comPrazo(openingServer, serverTimeout, 'abrir servidor de capturas');
    } catch (error) {
      // Servidor que abrir depois do prazo é fechado ao chegar, com espera limitada.
      openingServer
        .then((late) =>
          comPrazo(late.close(), prazoLimpeza(), 'fechar servidor de capturas').catch(
            () => undefined,
          ),
        )
        .catch(() => undefined);
      throw error;
    }
  } catch (error) {
    warnings.push(
      `recortes não gerados (servidor de capturas: ${categoriaErro(error)}); capturas originais preservadas.`,
    );
    return warnings;
  }

  let page: Page | null = null;
  const skipped: string[] = [];
  try {
    for (const issue of shots) {
      const s = issue.screenshot;
      const h = s?.highlight;
      if (!s || !h) continue;
      if (restante() <= 0) {
        skipped.push(issue.id);
        continue;
      }
      // Inteiros: o navegador recusa viewport fracionário (destaques vêm em px com fração).
      const w = Math.round(Math.min(s.width, Math.max(CROP_MIN.width, h.width + 2 * CROP_PADDING)));
      const ht = Math.round(
        Math.min(
          s.height,
          Math.max(CROP_MIN.height, Math.round((w * 9) / 16), h.height + 2 * CROP_PADDING),
        ),
      );
      const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max));
      const x = Math.round(clamp(h.x + h.width / 2 - w / 2, s.width - w));
      const y = Math.round(clamp(h.y + h.height / 2 - ht / 2, s.height - ht));
      const src = `capturas/recorte-${issue.id}.png`;
      let stage = 'abrir página';
      try {
        if (!page) {
          const pageTimeout = prazoEtapa();
          const opening = browser.newPage();
          try {
            page = await comPrazo(opening, pageTimeout, stage);
          } catch (error) {
            // Página que abrir depois do prazo é descartada, nunca reaproveitada.
            opening.then((late) => fecharPagina(late)).catch(() => undefined);
            throw error;
          }
        }
        stage = 'viewport';
        const viewportTimeout = prazoEtapa();
        await comPrazo(page.setViewportSize({ width: w, height: ht }), viewportTimeout, stage);
        stage = 'conteúdo';
        const contentTimeout = prazoEtapa();
        await comPrazo(
          page.setContent(
            `<body style="margin:0;background:#fff"><div style="position:relative;width:${w}px;height:${ht}px;overflow:hidden"><img src="${server.url}${s.src}" style="position:absolute;left:${-x}px;top:${-y}px"><div style="position:absolute;left:${h.x - x - 4}px;top:${h.y - y - 4}px;width:${h.width + 2}px;height:${h.height + 2}px;border:3px solid #ff3d7f;box-shadow:0 0 0 3px #ffffff;border-radius:4px"></div></div></body>`,
            { waitUntil: 'load', timeout: contentTimeout },
          ),
          contentTimeout,
          stage,
        );
        stage = 'screenshot';
        const screenshotTimeout = prazoEtapa();
        // Buffer, não path: captura que terminar depois do prazo é descartada e
        // nunca grava no destino final depois da limpeza do catch.
        const image = await comPrazo(
          page.screenshot({
            clip: { x: 0, y: 0, width: w, height: ht },
            timeout: screenshotTimeout,
          }),
          screenshotTimeout,
          stage,
        );
        stage = 'gravar recorte';
        const writeTimeout = prazoEtapa();
        const tempPath = join(outDir, `${src}.tmp`);
        try {
          await comPrazo((options.writeFile ?? writeFile)(tempPath, image), writeTimeout, stage);
          const renameTimeout = prazoEtapa();
          const renaming = rename(tempPath, join(outDir, src));
          try {
            await comPrazo(renaming, renameTimeout, stage);
          } catch (error) {
            // Rename que concluir depois do prazo não deixa o destino final para trás.
            renaming
              .then(() =>
                comPrazo(rm(join(outDir, src), { force: true }), prazoLimpeza(), 'remover recorte'),
              )
              .catch(() => undefined);
            throw error;
          }
        } catch (error) {
          await comPrazo(rm(tempPath, { force: true }), prazoLimpeza(), 'remover recorte').catch(
            () => undefined,
          );
          throw error;
        }
        s.crop = { src, width: w, height: ht, x, y };
      } catch (error) {
        s.crop = null;
        // Sem arquivo parcial nem recorte de geração anterior apontando para esta evidência.
        await comPrazo(
          rm(join(outDir, src), { force: true }),
          prazoLimpeza(),
          'remover recorte',
        ).catch(() => undefined);
        warnings.push(
          `recorte da evidência ${issue.id} não gerado (${stage}: ${categoriaErro(error)}); captura original preservada.`,
        );
        // A página que falhou pode estar travada: fecha e o próximo recorte abre outra.
        await fecharPagina(page);
        page = null;
      }
    }
  } finally {
    await fecharPagina(page);
    await comPrazo(server.close(), prazoLimpeza(), 'fechar servidor de capturas').catch(
      (error: unknown) => {
        warnings.push(
          `servidor de capturas dos recortes não fechou (${categoriaErro(error)}); capturas originais preservadas.`,
        );
      },
    );
  }
  if (skipped.length > 0) {
    warnings.push(
      `recortes de ${skipped.length} evidência(s) não gerados (orçamento de tempo dos recortes esgotado): ${skipped.join(', ')}; capturas originais preservadas.`,
    );
  }
  return warnings;
}
