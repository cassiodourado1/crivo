import type { Browser } from 'playwright';
import type { AuditRun } from '../contracts/findings.js';

/** Prazo padrão para o navegador abrir e responder (lançamento, versão e primeiro contexto). */
export const DEFAULT_BROWSER_STARTUP_TIMEOUT_MS = 60_000;

/** Prazo para fechar um navegador travado; depois disso, a execução segue sem esperar. */
const CLOSE_GRACE_MS = 5_000;

/**
 * Causa provável de o navegador não ter iniciado. `ausente`, `bloqueado`, `sem-permissao`,
 * `dependencias` e `tempo` vêm de sinais conhecidos; `desconhecido` mantém a mensagem original.
 */
export type BrowserStartupKind =
  'ausente' | 'bloqueado' | 'sem-permissao' | 'dependencias' | 'tempo' | 'desconhecido';

export interface BrowserStartupDiagnosis {
  kind: BrowserStartupKind;
  /** Motivo em português, curto, para o usuário. */
  motivo: string;
  /** O que fazer, sem sugerir contornar proteções do Chromium. */
  sugestao: string;
}

/** O navegador não respondeu no prazo (lançamento, versão ou contexto inicial). */
export class BrowserStartupTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Tempo esgotado ao iniciar o navegador (${timeoutMs} ms sem resposta).`);
    this.name = 'BrowserStartupTimeoutError';
  }
}

/** Falha de inicialização classificada, usada por módulos que não produzem findings.json. */
export class BrowserStartupFailureError extends Error {
  constructor(
    readonly diagnosis: BrowserStartupDiagnosis,
    options?: ErrorOptions,
  ) {
    super(`O navegador não pôde ser iniciado: ${diagnosis.motivo}`, options);
    this.name = 'BrowserStartupFailureError';
  }
}

/**
 * Lançado por `runAudit` com `requireBrowser: true` quando o navegador não inicia. Carrega a
 * execução parcial válida (todas as unidades não verificadas, com o motivo em `limitations`),
 * para que quem chama grave o findings.json em vez de descartá-lo.
 */
export class BrowserUnavailableError extends Error {
  constructor(
    readonly diagnosis: BrowserStartupDiagnosis,
    readonly run: AuditRun,
  ) {
    super(`O navegador não pôde ser iniciado: ${diagnosis.motivo}`);
    this.name = 'BrowserUnavailableError';
  }
}

function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString('pt-BR')} s`;
}

const SUGESTAO_INSTALAR =
  'Instale o Chromium do Playwright: pnpm --filter @validador/core exec playwright install chromium. Em Linux, use --with-deps (ver README, seção Solução de problemas).';

/**
 * Classifica a falha de inicialização pela mensagem do Playwright ou do sistema. A ordem importa:
 * "somente leitura" vem antes da permissão genérica. Não tenta contornar nada.
 */
export function diagnoseBrowserStartupError(error: unknown): BrowserStartupDiagnosis {
  if (error instanceof BrowserStartupTimeoutError) {
    return {
      kind: 'tempo',
      motivo: `o navegador não respondeu em ${formatDuration(error.timeoutMs)}.`,
      sugestao:
        'Verifique se o ambiente está sobrecarregado ou bloqueado (por exemplo, sandbox ou política de segurança do sistema) e tente de novo.',
    };
  }
  const raw = error instanceof Error ? error.message : String(error);
  const primeiraLinha = raw.split('\n')[0] ?? raw;
  if (/executable doesn'?t exist at/i.test(raw)) {
    return {
      kind: 'ausente',
      motivo: 'o Chromium do Playwright não está instalado neste ambiente.',
      sugestao: SUGESTAO_INSTALAR,
    };
  }
  if (/read-only file system|EROFS/i.test(raw)) {
    return {
      kind: 'sem-permissao',
      motivo:
        'o ambiente não permite gravar arquivos temporários (sistema de arquivos somente leitura).',
      sugestao:
        'Em contêiner com raiz somente leitura, monte uma área gravável em /tmp (tmpfs) e deixe o cache do Playwright acessível.',
    };
  }
  if (/MachPortRendezvousServer|bootstrap_look_up|No usable sandbox|sandbox/i.test(raw)) {
    return {
      kind: 'bloqueado',
      motivo: 'o sistema ou o ambiente bloqueou o Chromium ao iniciar.',
      sugestao:
        'Execute a ferramenta em um ambiente que permita o navegador. A ferramenta não desativa as proteções do Chromium para contornar esse bloqueio.',
    };
  }
  if (/EACCES|EPERM|Permission denied|Operation not permitted/i.test(raw)) {
    return {
      kind: 'sem-permissao',
      motivo: 'o ambiente negou permissão para executar o Chromium ou gravar seus arquivos.',
      sugestao: 'Verifique as permissões da pasta do cache do Playwright e da pasta temporária.',
    };
  }
  if (
    /missing dependencies to run browsers|error while loading shared libraries|cannot open shared object/i.test(
      raw,
    )
  ) {
    return {
      kind: 'dependencias',
      motivo: 'faltam bibliotecas do sistema para o Chromium.',
      sugestao:
        'Rode: pnpm --filter @validador/core exec playwright install --with-deps chromium (pode exigir privilégios de administrador).',
    };
  }
  return {
    kind: 'desconhecido',
    motivo: primeiraLinha.slice(0, 300),
    sugestao:
      'A causa não foi reconhecida. A mensagem completa está em limitations do findings.json.',
  };
}

async function closeWithGrace(browser: Browser): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const grace = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, CLOSE_GRACE_MS);
    timer.unref();
  });
  await Promise.race([browser.close().catch(() => undefined), grace]);
  clearTimeout(timer);
}

/**
 * Executa a sequência de inicialização (lançar, ler a versão, abrir o primeiro contexto) com
 * prazo. `track` deve receber o navegador assim que ele existir, para que possa ser fechado se
 * a sequência for interrompida. Sem prazo, um contexto travado deixaria a CLI sem resposta.
 */
export async function startBrowserWithDeadline<T>(
  timeoutMs: number,
  start: (track: (browser: Browser) => void) => Promise<T>,
): Promise<T> {
  let tracked: Browser | undefined;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new BrowserStartupTimeoutError(timeoutMs));
    }, timeoutMs);
  });
  const work = start((browser) => {
    tracked = browser;
    // Navegador que aparece depois do prazo: fecha já, sem deixar processo órfão.
    if (expired) void closeWithGrace(browser);
  });
  // Se o prazo vencer primeiro, a sequência continua em segundo plano; a rejeição dela não pode
  // virar erro não tratado.
  work.catch(() => undefined);
  try {
    return await Promise.race([work, deadline]);
  } catch (error) {
    if (tracked) await closeWithGrace(tracked);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Aplica o prazo e converte a falha para um erro com diagnóstico legível ao usuário. */
export async function startBrowserWithDiagnosis<T>(
  timeoutMs: number,
  start: (track: (browser: Browser) => void) => Promise<T>,
): Promise<T> {
  try {
    return await startBrowserWithDeadline(timeoutMs, start);
  } catch (error) {
    if (error instanceof BrowserStartupFailureError) throw error;
    throw new BrowserStartupFailureError(diagnoseBrowserStartupError(error), { cause: error });
  }
}
