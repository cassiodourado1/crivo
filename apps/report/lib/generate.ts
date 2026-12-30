import { buildApresentacaoHtml } from './apresentacao.ts';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { garantirEscritorExternoSuportado, withLock } from './trava.ts';
import {
  buildReportView,
  resolveBranding,
  resumoDoRelatorio,
  type ReportView,
  type ViewIssue,
} from './view-model.ts';

/** Tetos por etapa da finalização; o orçamento total (prazoMs) sempre limita. */
export const PRAZO_PADRAO_RELATORIO_MS = 10 * 60_000;
const LAUNCH_TIMEOUT_MS = 60_000;
const TRAVA_ESPERA_MAX_MS = 5 * 60_000;
const NUXT_TIMEOUT_MS = 5 * 60_000;
const PDF_TIMEOUT_MS = 2 * 60_000;
const FECHO_GRACA_MS = 5_000;
/**
 * Reserva explícita de limpeza dentro do prazo absoluto da finalização
 * (parecer Codex 2026-12-29, PR #104): o trabalho (leituras, gravações,
 * trava, Nuxt, PDFs) só pode consumir o orçamento até
 * `prazoTotal - reserva`; o restante é só para os fechamentos (página,
 * servidor local, navegador) e a liberação da trava, que dividem o que
 * sobra do prazo absoluto em vez de cada um somar uma graça própria além
 * dele. Teto de 15 s (trava + servidor + navegador, 5 s cada) ou 25% de
 * orçamentos curtos, o que for menor.
 */
const RESERVA_LIMPEZA_MAX_MS = 15_000;

export function reservaLimpezaMs(prazoTotalMs: number): number {
  if (!Number.isFinite(prazoTotalMs)) return RESERVA_LIMPEZA_MAX_MS;
  return Math.min(RESERVA_LIMPEZA_MAX_MS, Math.max(0, Math.floor(prazoTotalMs * 0.25)));
}

/**
 * Graça de um fechamento dividindo o restante do prazo absoluto pelos
 * fechamentos que ainda faltam: nenhum fechamento consome a fatia dos
 * seguintes, e a soma nunca passa do prazo absoluto.
 */
export function gracaLimpezaMs(restanteTotalMs: number, fechosRestantes: number): number {
  if (restanteTotalMs <= 0) return 0;
  return Math.min(FECHO_GRACA_MS, Math.floor(restanteTotalMs / Math.max(1, fechosRestantes)));
}

/** Erro de prazo da finalização, com a etapa nomeada. */
export class PrazoRelatorioError extends Error {
  constructor(etapa: string, ms: number) {
    super(`Tempo esgotado na finalização do relatório (${etapa}, ${ms} ms sem concluir).`);
    this.name = 'PrazoRelatorioError';
  }
}

/**
 * Espera no máximo `ms` pela etapa; o resultado tardio é descartado e a
 * rejeição tardia é consumida. Prazo vencido (ms <= 0) não começa a etapa.
 * Sem limite finito (execução manual sem orçamento), espera a etapa.
 */
export async function etapaComPrazo<T>(
  etapa: string,
  ms: number,
  trabalho: Promise<T> | (() => Promise<T>),
): Promise<T> {
  if (ms <= 0) throw new PrazoRelatorioError(etapa, ms);
  const promessa = typeof trabalho === 'function' ? trabalho() : trabalho;
  promessa.catch(() => undefined);
  if (!Number.isFinite(ms)) return promessa;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promessa,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new PrazoRelatorioError(etapa, ms)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fecha com graça limitada e nunca lança: fechamento pendurado não segura o
 * terminal. O fechamento é sempre disparado, mesmo com graça zero; só a
 * espera é limitada.
 */
export async function fecharComGraca(
  fechar: () => Promise<unknown>,
  gracaMs: number = FECHO_GRACA_MS,
): Promise<boolean> {
  let fechamento: Promise<unknown>;
  try {
    fechamento = fechar();
  } catch {
    return false;
  }
  fechamento.catch(() => undefined);
  if (gracaMs <= 0) return false;
  if (!Number.isFinite(gracaMs)) {
    try {
      await fechamento;
      return true;
    } catch {
      return false;
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      fechamento,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('fechamento sem concluir')), gracaMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type GracaTardia = number | (() => number);
const resolverGraca = (graca: GracaTardia): number =>
  typeof graca === 'function' ? graca() : graca;

/**
 * Abre um recurso com prazo; recurso que só aparece depois do prazo (ou de
 * uma falha) tem o fechamento registrado ao chegar, com a graça calculada
 * na chegada (fatia do restante do prazo absoluto) e nunca é usado.
 */
async function abrirComPrazo<T>(
  etapa: string,
  abrir: () => Promise<T>,
  fechar: (recurso: T) => Promise<unknown>,
  ms: number,
  gracaTardioMs: GracaTardia,
): Promise<T> {
  let abertura: Promise<T> | undefined;
  try {
    return await etapaComPrazo(etapa, ms, () => {
      abertura = abrir();
      return abertura;
    });
  } catch (error) {
    abertura
      ?.then((tardio) => fecharComGraca(() => fechar(tardio), resolverGraca(gracaTardioMs)))
      .catch(() => undefined);
    throw error;
  }
}

/**
 * Lança o navegador da finalização com prazo; navegador que só aparece
 * depois do prazo é fechado com graça e nunca é usado.
 */
export async function lancarComPrazo(
  lancar: () => Promise<Browser>,
  ms: number,
  gracaTardioMs: GracaTardia = FECHO_GRACA_MS,
): Promise<Browser> {
  return abrirComPrazo('abertura do navegador', lancar, (b) => b.close(), ms, gracaTardioMs);
}

/**
 * Abre o servidor local dos PDFs com prazo; servidor tardio (serveDirectory
 * que resolve depois do prazo) tem o fechamento registrado e nunca é usado.
 */
export async function abrirServidorComPrazo(
  abrir: () => Promise<{ url: string; close(): Promise<void> }>,
  ms: number,
  gracaTardioMs: GracaTardia = FECHO_GRACA_MS,
): Promise<{ url: string; close(): Promise<void> }> {
  return abrirComPrazo('servidor local dos PDFs', abrir, (s) => s.close(), ms, gracaTardioMs);
}

/** Abre a página do PDF com prazo; página tardia é fechada e nunca usada. */
async function abrirPaginaComPrazo(
  browser: Browser,
  ms: number,
  gracaTardioMs: GracaTardia = FECHO_GRACA_MS,
): Promise<Page> {
  return abrirComPrazo(
    'abertura da página do PDF',
    () => browser.newPage(),
    (pagina) => pagina.close(),
    ms,
    gracaTardioMs,
  );
}

/**
 * Subprocesso (Nuxt) em grupo de processos próprio, com prazo e kill do
 * GRUPO: vencido, não basta matar o filho direto — um descendente pode
 * sobreviver escrevendo em `.output` (parecer Codex 2026-12-29, PR #104
 * rodada 3). A promessa só assenta com evidência de que o grupo inteiro
 * cessou (`kill(-pid, 0)` com ESRCH), inclusive na saída normal ou com
 * erro, quando um descendente pode ter ficado para trás. Grupo que não
 * cessa mantém a promessa pendente: a mutação registrada segura a trava
 * (settleBeforeRelease) e, se o worker sair, o registro do escritor na
 * trava faz a próxima geração esperar a mesma evidência ou falhar
 * explícita no prazo dela. Quem chamou continua limitado pelo prazo
 * absoluto da finalização, que corre por fora desta promessa.
 * `aoIniciar` recebe o PID do líder do grupo logo após o spawn, para o
 * registro do escritor externo na trava. No Windows não há grupo POSIX
 * para sondar/matar: sondar só o filho direto liberaria a trava com um
 * descendente ainda escrevendo, então o escritor é recusado com erro
 * explícito antes do spawn (parecer Codex 2026-12-30 sobre 77eda88;
 * cessação de árvore via Job Objects fica fora desta correção).
 * `opcoes.plataforma` é simulação de regressão e só endurece a recusa
 * (simular 'win32'); a decisão é da plataforma real, então passar 'linux'
 * no Windows não contorna a guarda nem chega ao spawn.
 */
export async function executarComPrazo(
  arquivo: string,
  args: string[],
  opcoes: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    maxBuffer: number;
    aoIniciar?: (pid: number) => void;
    plataforma?: NodeJS.Platform;
  },
  ms: number,
): Promise<void> {
  garantirEscritorExternoSuportado(opcoes.plataforma);
  if (ms <= 0) throw new PrazoRelatorioError('subprocesso', ms);
  await new Promise<void>((resolve, reject) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(arquivo, args, {
        cwd: opcoes.cwd,
        env: opcoes.env,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const pid = child.pid;
    let assentado = false;
    let saiu = false;
    let estourouPrazo = false;
    let excedeuBuffer = false;
    let codigo: number | null = null;
    let sinal: NodeJS.Signals | null = null;
    let erroSpawn: Error | null = null;
    let bytes = 0;
    let stderr = '';
    let timerPrazo: ReturnType<typeof setTimeout> | undefined;
    let timerGrupo: ReturnType<typeof setTimeout> | undefined;
    const grupoVivo = (): boolean => {
      if (!pid) return false;
      try {
        // Só POSIX chega aqui: o Windows foi recusado antes do spawn.
        process.kill(-pid, 0);
        return true;
      } catch (error) {
        // ESRCH: grupo extinto, evidência de cessação. Outro erro (EPERM
        // inclusive): trata como vivo, falha fechada.
        return (error as NodeJS.ErrnoException).code !== 'ESRCH';
      }
    };
    const matarGrupo = (): void => {
      try {
        if (pid) process.kill(-pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          // processo já encerrado
        }
      }
    };
    const concluir = (): void => {
      if (assentado || !saiu) return;
      if (grupoVivo()) {
        // Filho saiu, mas um descendente segue no grupo podendo escrever:
        // mata o grupo e só assenta quando ele estiver extinto.
        matarGrupo();
        timerGrupo = setTimeout(concluir, 10);
        return;
      }
      assentado = true;
      if (timerPrazo) clearTimeout(timerPrazo);
      if (timerGrupo) clearTimeout(timerGrupo);
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (estourouPrazo) reject(new PrazoRelatorioError('subprocesso', ms));
      else if (excedeuBuffer)
        reject(new Error(`Subprocesso excedeu o limite de saída (${opcoes.maxBuffer} bytes).`));
      else if (erroSpawn) reject(erroSpawn);
      else if (codigo !== 0)
        reject(
          new Error(
            `Subprocesso terminou com ${sinal ? `sinal ${sinal}` : `código ${codigo}`}.${stderr.trim() ? ` ${stderr.trim().split('\n').slice(-3).join(' ').slice(0, 500)}` : ''}`,
          ),
        );
      else resolve();
    };
    const aoReceber = (chunk: Buffer, ehStderr: boolean): void => {
      bytes += chunk.length;
      if (ehStderr) stderr = (stderr + String(chunk)).slice(-4_000);
      if (bytes > opcoes.maxBuffer && !excedeuBuffer) {
        excedeuBuffer = true;
        matarGrupo();
      }
    };
    child.stdout?.on('data', (chunk: Buffer) => aoReceber(chunk, false));
    child.stderr?.on('data', (chunk: Buffer) => aoReceber(chunk, true));
    child.on('error', (error) => {
      erroSpawn = error;
      saiu = true;
      concluir();
    });
    child.on('exit', (code, signal) => {
      codigo = code;
      sinal = signal;
      saiu = true;
      concluir();
    });
    if (Number.isFinite(ms)) {
      timerPrazo = setTimeout(
        () => {
          estourouPrazo = true;
          matarGrupo();
        },
        Math.max(1, ms),
      );
    }
    if (pid) {
      try {
        opcoes.aoIniciar?.(pid);
      } catch (error) {
        erroSpawn = error instanceof Error ? error : new Error(String(error));
        matarGrupo();
      }
    }
  });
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
   * reserva para persistir o terminal; vencido, a geração falha explícito em
   * vez de pendurar até o kill externo (caso 03). Padrão: 10 min.
   *
   * É um prazo absoluto compartilhado: dentro dele há uma reserva explícita
   * de limpeza (reservaLimpezaMs) que o trabalho não pode consumir; todas as
   * operações (leituras e gravações, inclusive mkdir/writeFile/leitura do
   * HTML dentro da trava) correm contra o restante até o fim da reserva, e
   * os fechamentos (página, servidor local, navegador) e a liberação da
   * trava dividem o restante do prazo absoluto (gracaLimpezaMs). Mutação
   * serializada (.gerado/.output) vencida pelo prazo não é cancelada pela
   * corrida: a trava só libera depois que ela assenta, então o efeito
   * tardio nunca atinge a próxima geração, sem prender esta além do prazo.
   */
  prazoMs?: number;
  /**
   * Dependências injetáveis só para regressão controlada de prazo (caso 03);
   * produção usa as reais. Permite pendurar uma operação (ex.: writeFile
   * dentro da trava) e provar que o orçamento curto é respeitado ponta a
   * ponta, sem tocar nas pastas compartilhadas do app.
   */
  dependencias?: {
    /** Pasta do app Nuxt (trava, .gerado, .output, estatico). */
    appDir?: string;
    lancarNavegador?: (timeoutMs: number) => Promise<Browser>;
    readFile?: (path: string, encoding?: 'utf8') => Promise<string | Buffer>;
    writeFile?: (path: string, data: string) => Promise<void>;
    mkdir?: (path: string) => Promise<void>;
    /** Remoção recursiva das pastas compartilhadas (.gerado/.output) dentro da trava. */
    rm?: (path: string) => Promise<void>;
    serveDirectory?: (dir: string) => Promise<{ url: string; close(): Promise<void> }>;
    /**
     * Plataforma simulada só para regressão da recusa no Windows: simular
     * 'win32' recusa em qualquer host, mas simular 'linux' nunca relaxa a
     * decisão da plataforma real — no Windows a geração é recusada antes
     * de leitura, navegador ou mutação, com ou sem simulação.
     */
    plataforma?: NodeJS.Platform;
  };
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
 * .gerado e .output do app). No Windows, falha explícita antes de qualquer leitura, navegador
 * ou mutação: sem grupo POSIX, a cessação da árvore do escritor (Nuxt) é improvável e a trava
 * poderia liberar com um descendente ainda escrevendo — use Linux/POSIX ou WSL.
 */
export async function generateReport(options: GenerateOptions): Promise<GenerateResult> {
  garantirEscritorExternoSuportado(options.dependencias?.plataforma);
  const prazoTotalMs = options.prazoMs ?? PRAZO_PADRAO_RELATORIO_MS;
  const inicioGeracao = Date.now();
  const reservaMs = reservaLimpezaMs(prazoTotalMs);
  /** Restante até o fim do prazo absoluto (trabalho + reserva de limpeza). */
  const restanteTotalMs = () => prazoTotalMs - (Date.now() - inicioGeracao);
  /** Restante que o trabalho pode consumir, sem tocar na reserva de limpeza. */
  const restanteTrabalhoMs = () => restanteTotalMs() - reservaMs;
  /** Prazo da etapa: teto próprio, fração do restante de trabalho e a reserva intacta. */
  const prazoEtapa = (etapa: string, tetoMs: number, fracaoDoRestante = 1): number => {
    const restante = restanteTrabalhoMs();
    if (restante <= 0) throw new PrazoRelatorioError(etapa, prazoTotalMs);
    return Math.max(1, Math.min(tetoMs, Math.floor(restante * fracaoDoRestante)));
  };
  /** Etapa de trabalho corrida contra o prazo absoluto compartilhado. */
  const etapa = <T>(
    nome: string,
    tetoMs: number,
    trabalho: () => Promise<T>,
    fracaoDoRestante = 1,
  ): Promise<T> => etapaComPrazo(nome, prazoEtapa(nome, tetoMs, fracaoDoRestante), trabalho);

  const deps = options.dependencias ?? {};
  const appDir = deps.appDir ?? APP_DIR;
  const lerTexto = (path: string): Promise<string> =>
    deps.readFile ? (deps.readFile(path, 'utf8') as Promise<string>) : readFile(path, 'utf8');
  const lerBinario = (path: string): Promise<Buffer> =>
    deps.readFile ? (deps.readFile(path) as Promise<Buffer>) : readFile(path);
  const gravar = (path: string, data: string): Promise<void> =>
    deps.writeFile ? deps.writeFile(path, data) : writeFile(path, data);
  const criarPasta = (path: string): Promise<void> =>
    deps.mkdir ? deps.mkdir(path) : mkdir(path, { recursive: true }).then(() => undefined);
  const removerPasta = (path: string): Promise<void> =>
    deps.rm ? deps.rm(path) : rm(path, { recursive: true, force: true });
  const semTeto = Number.POSITIVE_INFINITY;

  /**
   * Mutações nas pastas compartilhadas (.gerado/.output) dentro da trava,
   * ainda em curso. A corrida de prazo abandona a espera, não cancela a
   * operação: gravação ou remoção vencida pode produzir efeito depois. Se a
   * trava fosse liberada com a mutação viva, a próxima geração recriaria
   * .gerado/.output e o efeito tardio cairia nos dados dela (parecer Codex
   * 2026-12-29, PR #104 rodada 2). Por isso toda mutação serializada é
   * registrada aqui e a liberação da trava espera o assentamento delas em
   * segundo plano (settleBeforeRelease): esta geração falha no prazo, a
   * próxima espera na trava e só entra depois do efeito tardio.
   */
  const mutacoesSerializadas = new Set<Promise<unknown>>();
  const registrarMutacao = <T>(mutacao: Promise<T>): Promise<T> => {
    mutacoesSerializadas.add(mutacao);
    const limpar = () => mutacoesSerializadas.delete(mutacao);
    mutacao.then(limpar, limpar);
    return mutacao;
  };
  /** Etapa de mutação serializada: corrida de prazo + registro do efeito tardio. */
  const etapaMutacao = <T>(nome: string, tetoMs: number, trabalho: () => Promise<T>): Promise<T> =>
    etapaComPrazo(nome, prazoEtapa(nome, tetoMs), () => registrarMutacao(trabalho()));
  /**
   * Promessa do assentamento das mutações pendentes, ou null se nada pende.
   * O sinal de cessação é a RESOLUÇÃO: `allSettled` só resolve depois que
   * cada mutação registrada assentou (sucesso ou falha), ou seja, nenhum
   * efeito tardio ainda pode cair nas pastas da próxima geração. Rejeição
   * desta promessa significaria incerteza e reteria a trava (contrato em
   * trava.ts); o produtor aqui nunca rejeita.
   */
  const assentamentoMutacoes = (): Promise<void> | null => {
    if (mutacoesSerializadas.size === 0) return null;
    return (async () => {
      while (mutacoesSerializadas.size > 0) {
        await Promise.allSettled([...mutacoesSerializadas]);
      }
    })();
  };

  const findingsPath = resolve(options.findingsPath);
  const outDir = resolve(options.outDir);
  const sourceDir = dirname(findingsPath);
  const runData = parseFindingsJson(
    await etapa('leitura do findings.json', semTeto, () => lerTexto(findingsPath)),
  );
  const warnings: string[] = [];
  let brandingInput: unknown = {};
  if (options.brandingPath) {
    try {
      brandingInput = JSON.parse(
        await etapa('leitura da marca', semTeto, () =>
          lerTexto(resolve(options.brandingPath as string)),
        ),
      );
    } catch (error) {
      if (error instanceof PrazoRelatorioError) throw error;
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
        sizes.set(
          p,
          pngSize(await etapa('leitura de captura', semTeto, () => lerBinario(join(sourceDir, p)))),
        );
      } catch (error) {
        if (error instanceof PrazoRelatorioError) throw error;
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
      JSON.parse(
        await etapa('leitura do desempenho.json', semTeto, () =>
          lerTexto(resolve(options.desempenhoPath as string)),
        ),
      ),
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
      JSON.parse(
        await etapa('leitura do diagnostico.json', semTeto, () =>
          lerTexto(resolve(options.diagnosticoPath as string)),
        ),
      ),
    );
    if (diag.target.origin !== runData.target.origin) {
      warnings.push(
        `diagnostico.json de outra origem (${diag.target.origin}); seção de diagnóstico omitida.`,
      );
    } else {
      view.diagnostico = buildDiagnosticoView(diag);
    }
  }
  await etapa('preparação da pasta de saída', semTeto, () =>
    criarPastaDeSaida(join(outDir, 'capturas')),
  );
  let pdf: string | null = null;
  let pdfTecnico: string | null = null;
  let apresentacao: string | null = null;
  let capturesCopied = 0;
  const launchMs = prazoEtapa('abertura do navegador', LAUNCH_TIMEOUT_MS);
  const browser = await lancarComPrazo(
    () =>
      deps.lancarNavegador
        ? deps.lancarNavegador(launchMs)
        : chromium.launch({ timeout: launchMs }),
    launchMs,
    () => gracaLimpezaMs(restanteTotalMs(), 1),
  );
  try {
    warnings.push(
      ...(await cropEvidence(view.issues, sourceDir, outDir, browser, {
        budgetMs: prazoEtapa('recortes de evidência', CROP_BUDGET_MS, 0.25),
        // Limpeza dos recortes também não consome a reserva da finalização.
        prazoFinalMs: inicioGeracao + prazoTotalMs - reservaMs,
        ...(deps.serveDirectory ? { serveDirectory: deps.serveDirectory } : {}),
      })),
    );

    // .gerado e .output são pastas compartilhadas do app Nuxt: a geração é serializada entre
    // processos (CLI, servidor, testes em paralelo) para um relatório nunca receber os dados de
    // outro.
    // Espera pela trava limitada a metade do restante de trabalho: sobra
    // orçamento para gerar (Nuxt) e imprimir (PDF) ou falhar explícito
    // dentro do prazo, sem tocar na reserva de limpeza.
    const esperaTravaMs = prazoEtapa('espera pela trava de geração', TRAVA_ESPERA_MAX_MS, 0.5);
    // A corrida externa até o fim do prazo absoluto cobre também aquisição e
    // liberação da trava penduradas no sistema de arquivos; o trabalho dentro
    // da trava já corre contra o restante sem a reserva.
    const built = await etapaComPrazo('geração serializada do HTML', restanteTotalMs(), () =>
      withLock(
        join(appDir, '.gerando'),
        async (trava) => {
          const gen = join(appDir, '.gerado');
          // Toda mutação nas pastas compartilhadas passa por etapaMutacao:
          // se o prazo vencer com a operação viva, a trava só libera depois
          // que ela assentar (efeito tardio isolado desta geração).
          await etapaMutacao('preparação da geração', 60_000, () => removerPasta(gen));
          await etapaMutacao('preparação da geração', 60_000, () => criarPasta(gen));
          await etapaMutacao('gravação dos dados da geração', semTeto, () =>
            gravar(join(gen, 'relatorio.json'), JSON.stringify(view)),
          );
          // Textos do prompt de correção (Etapa 1), usados só pelo diálogo opcional do relatório.
          await etapaMutacao('gravação dos dados da geração', semTeto, () =>
            gravar(join(gen, 'correcao.json'), JSON.stringify(prepararPacote(runData))),
          );
          await etapaMutacao('preparação da geração', 60_000, () =>
            removerPasta(join(appDir, '.output')),
          );
          // Nuxt em grupo próprio, com timeout e kill do grupo, deixando
          // fração do restante para os PDFs. O escritor externo é
          // registrado na trava ANTES do spawn (intenção) e confirmado com
          // o PID do grupo logo após: se esta geração devolver erro pelo
          // prazo absoluto com o subprocesso pendente e o worker sair, a
          // próxima geração só recupera a trava com evidência de que o
          // grupo cessou, ou falha explícita no prazo dela — a saída do
          // worker, sozinha, não admite ninguém (rodada 3).
          const escritor = await etapaMutacao('registro do escritor da geração', 60_000, () =>
            trava.registrarEscritorExterno(),
          );
          try {
            await registrarMutacao(
              executarComPrazo(
                process.execPath,
                [join(appDir, 'node_modules/nuxt/bin/nuxt.mjs'), 'generate'],
                {
                  cwd: appDir,
                  env: { ...process.env, NUXT_TELEMETRY_DISABLED: '1' },
                  maxBuffer: 32 * 1024 * 1024,
                  aoIniciar: (pid) => {
                    void escritor.confirmar(pid).catch(() => undefined);
                  },
                  ...(deps.plataforma ? { plataforma: deps.plataforma } : {}),
                },
                prazoEtapa('geração do HTML (Nuxt)', NUXT_TIMEOUT_MS, 0.7),
              ),
            );
          } finally {
            // Baixa só depois que o subprocesso assentou, o que já exige o
            // grupo extinto. Se ele seguir pendente além do prazo absoluto,
            // este finally não roda e o registro fica para a recuperação
            // da próxima geração. Baixa pendurada é mutação registrada:
            // segura a trava sem prender quem chamou além do prazo.
            await registrarMutacao(escritor.baixar()).catch((error: unknown) => {
              warnings.push(
                `registro do escritor da geração não baixado (${String(error)}); a próxima geração confere o grupo antes de recuperar a trava.`,
              );
            });
          }
          return etapa('leitura do HTML gerado', semTeto, () =>
            lerTexto(join(appDir, '.output/public/index.html')),
          );
        },
        {
          maxWaitMs: esperaTravaMs,
          // Liberação dividindo o restante do prazo absoluto com o
          // fechamento do navegador: graça calculada ao liberar, não fixa.
          releaseGraceMs: () => gracaLimpezaMs(restanteTotalMs(), 2),
          // Mutação vencida pelo prazo mas ainda viva segura a trava até
          // assentar (liberação em segundo plano): o efeito tardio cai nas
          // pastas desta geração, nunca nas da próxima.
          settleBeforeRelease: assentamentoMutacoes,
        },
      ),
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

    await etapa('gravação do relatório', semTeto, () => gravar(join(outDir, 'index.html'), html));
    // Resumo para a página de detalhe do servidor (Lote 2): contagens e três títulos principais.
    await etapa('gravação do relatório', semTeto, () =>
      gravar(join(outDir, 'resumo.json'), JSON.stringify(resumoDoRelatorio(view))),
    );
    const css = await etapa('leitura do CSS do relatório', semTeto, () =>
      lerTexto(join(appDir, 'estatico/relatorio.css')),
    );
    await etapa('gravação do relatório', semTeto, () =>
      gravar(
        join(outDir, 'relatorio.css'),
        options.parcial
          ? `${css}\n#aviso-parcial{margin:1rem auto;padding:1rem;max-width:72rem;border:2px solid #9a6700;border-radius:.5rem;background:#fff8c5;color:#24292f}#aviso-parcial p{margin:.4rem 0 0}\n`
          : css,
      ),
    );
    await etapa('gravação do relatório', semTeto, () =>
      copyFile(join(appDir, 'estatico/filtros.js'), join(outDir, 'filtros.js')),
    );
    await etapa('gravação do relatório', semTeto, () =>
      gravar(
        join(outDir, 'marca.css'),
        // Cores da marca (validadas contra o fundo escuro): tela e capa do PDF. As páginas internas
        // do PDF são claras e usam acentos próprios com contraste sobre branco.
        `@media screen{:root{--cor-primaria:${branding.corPrimaria};--cor-destaque:${branding.corDestaque}}}\n@media print{.capa{--cor-primaria:${branding.corPrimaria};--cor-destaque:${branding.corDestaque}}}\n@page{@bottom-left{content:${cssString(`${branding.nome} · ${branding.subtitulo}`)}}}\n`,
      ),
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
      const [origemStat, destinoStat] = await etapa('cópia de captura', semTeto, () =>
        Promise.all([stat(source).catch(() => null), stat(target).catch(() => null)]),
      );
      if (
        origemStat &&
        destinoStat &&
        origemStat.dev === destinoStat.dev &&
        origemStat.ino === destinoStat.ino
      )
        continue;
      await etapa('cópia de captura', semTeto, () => criarPastaDeSaida(dirname(target)));
      await etapa('cópia de captura', semTeto, () => copyFile(source, target));
      capturesCopied += 1;
    }

    await etapa('gravação da apresentação', semTeto, () =>
      gravar(join(outDir, APRESENTACAO_HTML), buildApresentacaoHtml(view)),
    );

    if (options.pdf !== false || options.pdfTecnico) {
      const server = await abrirServidorComPrazo(
        () => (deps.serveDirectory ?? serveDirectory)(outDir),
        prazoEtapa('servidor local dos PDFs', 30_000),
        () => gracaLimpezaMs(restanteTotalMs(), 2),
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
        // Servidor e navegador dividem o restante do prazo absoluto.
        await fecharComGraca(() => server.close(), gracaLimpezaMs(restanteTotalMs(), 2));
      }
    }
  } finally {
    await fecharComGraca(() => browser.close(), gracaLimpezaMs(restanteTotalMs(), 1));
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

/**
 * Prazo interno de um PDF: reserva explícita para fechar a página dentro do
 * próprio prazoMs (fatia do prazo absoluto da finalização), em vez de somar
 * uma graça de fechamento além dele.
 */
function prazoPdf(prazoMs: number) {
  const inicio = Date.now();
  const reservaFechoMs = Math.min(FECHO_GRACA_MS, Math.max(0, Math.floor(prazoMs * 0.25)));
  const restanteTotal = () => prazoMs - (Date.now() - inicio);
  const passo = (etapa: string): number => {
    const ms = restanteTotal() - reservaFechoMs;
    if (ms <= 0) throw new PrazoRelatorioError(etapa, prazoMs);
    return ms;
  };
  const gracaFecho = (): number => Math.min(FECHO_GRACA_MS, Math.max(0, restanteTotal()));
  return { passo, gracaFecho };
}

/** Slides 1280×720 (tamanho do @page da apresentação), com fundo. */
export async function printSlides(
  browser: Browser,
  url: string,
  path: string,
  prazoMs: number = PDF_TIMEOUT_MS,
): Promise<void> {
  const { passo, gracaFecho } = prazoPdf(prazoMs);
  const page = await abrirPaginaComPrazo(browser, passo('abertura da página do PDF'), gracaFecho);
  try {
    await etapaComPrazo('carga da página do PDF', passo('carga da página do PDF'), () =>
      page.goto(url, { waitUntil: 'load', timeout: passo('carga da página do PDF') }),
    );
    await etapaComPrazo('preparação do PDF', passo('preparação do PDF'), () =>
      page.emulateMedia({ media: 'print' }),
    );
    await etapaComPrazo('impressão do PDF', passo('impressão do PDF'), () =>
      page.pdf({ path, preferCSSPageSize: true, printBackground: true, tagged: true }),
    );
  } finally {
    await fecharComGraca(() => page.close(), gracaFecho());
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
  const { passo, gracaFecho } = prazoPdf(prazoMs);
  const page = await abrirPaginaComPrazo(browser, passo('abertura da página do PDF'), gracaFecho);
  try {
    await etapaComPrazo('carga da página do PDF', passo('carga da página do PDF'), () =>
      page.goto(url, { waitUntil: 'load', timeout: passo('carga da página do PDF') }),
    );
    await etapaComPrazo('preparação do PDF', passo('preparação do PDF'), () =>
      page.evaluate((m) => {
        document.documentElement.dataset.pdf = m;
        if (m === 'tecnico') {
          for (const d of Array.from(document.querySelectorAll('details'))) d.open = true;
        }
        document.title = `${document.title} (${m === 'tecnico' ? 'anexo técnico' : 'resumo executivo'})`;
      }, mode),
    );
    await etapaComPrazo('preparação do PDF', passo('preparação do PDF'), () =>
      page.emulateMedia({ media: 'print' }),
    );
    await etapaComPrazo('impressão do PDF', passo('impressão do PDF'), () =>
      page.pdf({
        path,
        preferCSSPageSize: true,
        printBackground: true,
        tagged: true,
        outline: true,
      }),
    );
  } finally {
    await fecharComGraca(() => page.close(), gracaFecho());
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
  /**
   * Fim absoluto (epoch ms) que nem etapa nem limpeza dos recortes podem
   * passar: a finalização passa o fim do orçamento de trabalho, para a
   * limpeza dos recortes não consumir a reserva de fechamento dela.
   */
  prazoFinalMs?: number;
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
  const atePrazoFinal = () =>
    options.prazoFinalMs === undefined ? Number.POSITIVE_INFINITY : options.prazoFinalMs - now();
  const prazoEtapa = () => {
    const ms = Math.min(timeoutMs, restante(), atePrazoFinal());
    if (ms <= 0) throw new CropBudgetError();
    return ms;
  };
  /**
   * Prazo da limpeza: limitado mesmo com o orçamento já estourado, e nunca
   * além do prazo final absoluto quando ele é passado.
   */
  const prazoLimpeza = () =>
    Math.max(0, Math.min(Math.max(250, Math.min(CROP_CLEANUP_MS, restante())), atePrazoFinal()));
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
